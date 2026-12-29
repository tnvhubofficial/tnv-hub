-- Keep the existing service-only RPC and the private receipt-details wrapper.
create or replace function public.review_membership_payment(
  member_id uuid, decision text, reference text default null, proof_image text default null,
  previous_receipt text default null
) returns jsonb language plpgsql set search_path = public as $$
declare
  member profiles%rowtype;
  proofs jsonb;
  proof jsonb;
  receipt text;
  stamp timestamptz;
  last_paid timestamptz;
  expiry date;
  prior date;
begin
  if decision is null or decision not in ('submit','approve','reject') then
    raise exception 'Invalid payment action';
  end if;
  perform pg_advisory_xact_lock(hashtext('payment_proofs'));
  select * into strict member from profiles where id=member_id for update;
  select detail->'items' into proofs from audit_log where action='payment_proofs' order by at desc limit 1;
  if found and jsonb_typeof(proofs) is distinct from 'array' then raise exception 'Invalid proof data'; end if;
  select item into proof from jsonb_array_elements(proofs) item where item->>'profile_id'=member_id::text limit 1;
  stamp := clock_timestamp();

  -- Legacy dates are optional on installations without a previous-site import.
  prior := coalesce((to_jsonb(member)->>'previous_membership_expiry')::date,
    ((to_jsonb(member)->>'previous_payment_verified_on')::date + interval '1 year')::date);
  select max(paid_at) into last_paid from payments where profile_id=member_id and status='paid';
  if last_paid is null and prior is null and member.membership_paid then
    last_paid := member.payment_confirmed_at;
  end if;
  expiry := coalesce(((last_paid at time zone 'Asia/Kolkata')::date + interval '1 year')::date,prior);
  if decision <> 'submit' and (proof is null or
      (reference is not null and reference is distinct from proof->>'gateway_ref')) then
    return jsonb_build_object('error','Payment proof changed. Refresh before reviewing.', 'status',409);
  end if;
  if decision in ('submit','approve') then
    if expiry > (stamp at time zone 'Asia/Kolkata')::date then
      return jsonb_build_object('error','Membership is active. Renewal opens on '||to_char(expiry,'DD/MM/YYYY')||'.','status',409);
    end if;
    if member.membership_paid and expiry is null then
      return jsonb_build_object('error','Please ask an admin to verify your payment date before paying again.','status',409);
    end if;
  end if;

  if decision='submit' then
    if nullif(trim(reference),'') is null then raise exception 'Missing payment reference'; end if;
    if proof->>'status'='pending_verification' then
      return jsonb_build_object('error','Payment proof is already awaiting verification.','status',409);
    end if;
    if exists (select from payments where gateway_ref=reference and status='paid')
       or exists (select from jsonb_array_elements(proofs) p where p->>'gateway_ref'=reference
          and p->>'profile_id'<>member_id::text and p->>'status'<>'rejected') then
      return jsonb_build_object('error','Payment reference already in use.','status',409);
    end if;
    proof := jsonb_build_object('profile_id',member_id,'gateway_ref',reference,'screenshot',proof_image,
      'amount_inr',365,'created_at',stamp,'status','pending_verification','payment_status','pending_verification');
  else
    -- Only a reversal of this exact proof may reuse its own receipt.
    receipt := coalesce(proof->>'receipt_no',proof->>'voided_receipt');
    if decision='approve' then
      if proof->>'status'='paid' or exists (select from payments where gateway_ref=proof->>'gateway_ref' and status='paid') then
        return jsonb_build_object('error','Payment reference already approved.','status',409);
      end if;
      if receipt is null then
        receipt := generate_receipt_no();
        insert into payments(profile_id,amount_inr,status,gateway_ref,receipt_no,paid_at)
          values(member_id,365,'paid',proof->>'gateway_ref',receipt,stamp);
      else
        update payments set status='paid',paid_at=stamp where profile_id=member_id
          and receipt_no=receipt and gateway_ref=proof->>'gateway_ref' and status='failed';
        if not found then raise exception 'Receipt conflict'; end if;
      end if;
      proof := proof || jsonb_build_object('status','paid','payment_status','paid','receipt_no',receipt,'paid_at',stamp);
    else
      if proof->>'status'='rejected' then
        return jsonb_build_object('error','Already rejected.','status',409);
      end if;
      if receipt is not null then
        update payments set status='failed' where profile_id=member_id and receipt_no=receipt and gateway_ref=proof->>'gateway_ref';
        if not found then raise exception 'Receipt conflict'; end if;
      end if;
      proof := proof || jsonb_build_object('status','rejected','payment_status','rejected','voided_receipt',receipt,'receipt_no',null,'paid_at',null);
    end if;
    select max(paid_at) into last_paid from payments where profile_id=member_id and status='paid';
    update profiles set membership_paid=coalesce(
      ((last_paid at time zone 'Asia/Kolkata')::date + interval '1 year')::date,
      prior,'-infinity'::date) > (stamp at time zone 'Asia/Kolkata')::date,
      payment_confirmed_at=last_paid where id=member_id;
  end if;
  select coalesce(jsonb_agg(item),'[]'::jsonb) into proofs from jsonb_array_elements(proofs) item
    where item->>'profile_id' is distinct from member_id::text;
  insert into audit_log(action,detail,at) values('payment_proofs',jsonb_build_object('items',jsonb_build_array(proof)||proofs),stamp);
  return jsonb_build_object('success',true,'status',proof->>'status','receipt_no',proof->>'receipt_no','paid_at',proof->>'paid_at','gateway_ref',proof->>'gateway_ref');
end;
$$;
