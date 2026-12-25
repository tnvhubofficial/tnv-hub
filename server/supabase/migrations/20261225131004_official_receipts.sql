-- The standalone signature is provisioned separately from the public repository.
create table public.receipt_signature (
  id smallint primary key check (id = 1),
  png_base64 text not null
);
alter table public.receipt_signature enable row level security;
revoke all on public.receipt_signature from public, anon, authenticated, service_role;
grant select on public.receipt_signature to service_role;

create or replace function public.generate_receipt_no()
returns text language sql security definer set search_path = public as $$
  select 'M/RCP-' || nextval('receipt_no_seq')::text;
$$;

-- Keep private receipt fields out of shared proofs, profile lists and audit payloads.
create table if not exists public.membership_receipt_details (
  profile_id uuid references public.profiles(id) on delete cascade,
  gateway_ref text not null,
  details jsonb not null,
  primary key (profile_id, gateway_ref)
);
alter table public.membership_receipt_details enable row level security;
revoke all on public.membership_receipt_details from public, anon, authenticated;
grant select, insert, update on public.membership_receipt_details to service_role;

create or replace function public.submit_membership_receipt(member_id uuid, reference text, proof_image text, receipt_data jsonb)
returns jsonb language plpgsql set search_path = public as $$
declare result jsonb;
begin
  result := review_membership_payment(member_id, 'submit', reference, proof_image);
  if result->>'status' = 'pending_verification' then
    insert into membership_receipt_details values(member_id, reference, receipt_data)
    on conflict(profile_id, gateway_ref) do update set details = excluded.details;
  end if;
  return result;
end;
$$;
revoke all on function public.submit_membership_receipt(uuid,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.submit_membership_receipt(uuid,text,text,jsonb) to service_role;

create or replace view public.membership_receipts with (security_invoker = true) as
select p.profile_id, p.gateway_ref, p.receipt_no, p.paid_at, p.amount_inr, d.details, m.full_name, m.address
from public.payments p join public.profiles m on m.id=p.profile_id
left join public.membership_receipt_details d on d.profile_id=p.profile_id and d.gateway_ref=p.gateway_ref
where p.status='paid' and p.receipt_no is not null;
revoke all on public.membership_receipts from public, anon, authenticated;
grant select on public.membership_receipts to service_role;

create or replace function public.review_membership_payment(
  member_id uuid, decision text, reference text default null, proof_image text default null,
  previous_receipt text default null
) returns jsonb language plpgsql set search_path = public as $$
declare
  proofs jsonb;
  proof jsonb;
  receipt text;
  paid boolean;
  stamp timestamptz;
begin
  if decision is null or decision not in ('submit','approve','reject') then
    raise exception 'Invalid payment action';
  end if;
  perform pg_advisory_xact_lock(hashtext('payment_proofs'));
  select membership_paid into strict paid from profiles where id = member_id for update;
  select detail->'items' into proofs from audit_log where action = 'payment_proofs' order by at desc limit 1;
  if found and jsonb_typeof(proofs) is distinct from 'array' then raise exception 'Invalid proof data'; end if;
  select item into proof from jsonb_array_elements(proofs) item where item->>'profile_id' = member_id::text limit 1;
  stamp := clock_timestamp();
  if decision = 'submit' then
    if paid then return jsonb_build_object('error','Membership already paid.', 'status',409); end if;
    if nullif(reference,'') is null then raise exception 'Missing payment reference'; end if;
    if exists (select 1 from payments where gateway_ref = reference and status = 'paid')
      or exists (select 1 from jsonb_array_elements(proofs) p where p->>'gateway_ref' = reference
        and p->>'profile_id' <> member_id::text and p->>'status' <> 'rejected') then
      return jsonb_build_object('error','Payment reference already in use.', 'status',409);
    end if;
    proof := jsonb_build_object('profile_id',member_id,'gateway_ref',reference,'screenshot',proof_image,
      'amount_inr',365,'created_at',stamp,'status','pending_verification','payment_status','pending_verification');
  else
    if proof is null then raise exception 'No payment proof found'; end if;
    receipt := coalesce(proof->>'receipt_no',proof->>'voided_receipt',previous_receipt);
    if decision = 'approve' then
      if paid then return jsonb_build_object('error','Already approved.', 'status',409); end if;
      if exists (select 1 from payments where gateway_ref = proof->>'gateway_ref' and status = 'paid' and profile_id <> member_id) then
        return jsonb_build_object('error','Payment reference already in use.', 'status',409);
      end if;
      if receipt is null then
        receipt := generate_receipt_no();
      end if;
      insert into payments(profile_id,amount_inr,status,gateway_ref,receipt_no,paid_at)
        values(member_id,365,'paid',proof->>'gateway_ref',receipt,stamp)
        on conflict(receipt_no) do update set status='paid', paid_at=stamp, gateway_ref=excluded.gateway_ref
        where payments.profile_id=member_id;
      if not found then raise exception 'Receipt conflict'; end if;
      proof := proof || jsonb_build_object('status','paid','payment_status','paid','receipt_no',receipt,'paid_at',stamp);
    else
      update payments set status='failed' where profile_id=member_id and receipt_no=receipt;
      proof := proof || jsonb_build_object('status','rejected','payment_status','rejected','voided_receipt',receipt,'receipt_no',null,'paid_at',null);
    end if;
    update profiles set membership_paid=(decision='approve') where id=member_id;
  end if;
  select coalesce(jsonb_agg(item),'[]'::jsonb) into proofs from jsonb_array_elements(proofs) item
    where item->>'profile_id' is distinct from member_id::text;
  insert into audit_log(action,detail,at) values('payment_proofs',jsonb_build_object('items',jsonb_build_array(proof)||proofs),stamp);
  return jsonb_build_object('success',true,'status',proof->>'status','receipt_no',proof->>'receipt_no','paid_at',proof->>'paid_at','gateway_ref',proof->>'gateway_ref');
end;
$$;
revoke all on function public.review_membership_payment(uuid,text,text,text,text) from public, anon, authenticated;
grant execute on function public.review_membership_payment(uuid,text,text,text,text) to service_role;

CREATE OR REPLACE FUNCTION public.record_supporting_gateway_payment(member_id uuid, reference text, outcome text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  member profiles%ROWTYPE;
  payment payments%ROWTYPE;
  stamp timestamptz := clock_timestamp();
  receipt text;
  plantation jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM pg_advisory_xact_lock(hashtext('payment_proofs'));
  SELECT * INTO member FROM profiles WHERE id = member_id AND participation_type = 'membership' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Supporting member not found.', 'status', 404); END IF;

  SELECT * INTO payment FROM payments WHERE gateway_ref = reference ORDER BY paid_at DESC LIMIT 1;
  IF FOUND AND payment.profile_id <> member_id THEN
    RETURN jsonb_build_object('error', 'Payment reference belongs to another member.', 'status', 409);
  END IF;
  IF outcome = 'failed' THEN
    UPDATE profiles SET gateway_payment_status = 'failed' WHERE id = member_id AND NOT membership_paid;
    RETURN jsonb_build_object('ok', true, 'status', 'failed');
  ELSIF outcome = 'refunded' THEN
    IF payment.id IS NULL THEN RETURN jsonb_build_object('error', 'Payment not found.', 'status', 404); END IF;
    UPDATE payments SET status = 'failed' WHERE id = payment.id;
    UPDATE profiles SET
      membership_paid = EXISTS (SELECT 1 FROM payments WHERE profile_id = member_id AND status = 'paid'),
      payment_confirmed_at = (SELECT max(paid_at) FROM payments WHERE profile_id = member_id AND status = 'paid'),
      gateway_payment_status = 'refunded'
    WHERE id = member_id;
    RETURN jsonb_build_object('ok', true, 'status', 'refunded');
  ELSIF outcome IS DISTINCT FROM 'paid' THEN
    RAISE EXCEPTION 'Invalid gateway payment outcome';
  END IF;
  IF payment.id IS NOT NULL THEN
    IF payment.status <> 'paid' THEN RETURN jsonb_build_object('error', 'Payment is no longer active.', 'status', 409); END IF;
    RETURN jsonb_build_object('ok', true, 'status', 'paid', 'idempotent', true, 'receipt_no', payment.receipt_no, 'tnv_id', member.tnv_id);
  END IF;

  receipt := generate_receipt_no();
  INSERT INTO payments(profile_id, amount_inr, status, gateway_ref, receipt_no, paid_at)
  VALUES(member_id, 365, 'paid', reference, receipt, stamp);
  UPDATE profiles SET membership_paid = true, gateway_payment_status = 'paid', payment_confirmed_at = stamp
  WHERE id = member_id;
  SELECT detail INTO plantation FROM audit_log WHERE action = 'supporting_tree_plantation' AND target = member_id
    AND detail->>'year' = to_char(stamp AT TIME ZONE 'Asia/Kolkata', 'YYYY') LIMIT 1;
  IF plantation IS NULL AND member.tree_dedication IS NOT NULL THEN
    plantation := coalesce(member.tree_dedication, '{}'::jsonb) || jsonb_build_object(
      'profile_id', member_id, 'member_name', member.full_name, 'receipt_no', receipt, 'status', 'queued',
      'honoree_name', coalesce(member.tree_dedication->>'honoree_name', member.full_name),
      'year', extract(year FROM stamp AT TIME ZONE 'Asia/Kolkata'), 'created_at', stamp);
    INSERT INTO audit_log(action, target, detail, at) VALUES ('supporting_tree_plantation', member_id, plantation, stamp);
  END IF;
  RETURN jsonb_build_object('ok', true, 'status', 'paid', 'receipt_no', receipt, 'tnv_id', member.tnv_id,
    'paid_at', stamp, 'tree_plantation', plantation);
END;
$$;
REVOKE ALL ON FUNCTION public.record_supporting_gateway_payment(uuid, text, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_supporting_gateway_payment(uuid, text, text) TO service_role;
