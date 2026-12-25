CREATE OR REPLACE FUNCTION public.record_supporting_gateway_payment(member_id uuid, reference text, outcome text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  member profiles%ROWTYPE;
  payment payments%ROWTYPE;
  stamp timestamptz := clock_timestamp();
  receipt text;
  serial_no text;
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

  serial_no := nextval('receipt_no_seq')::text;
  receipt := 'TNV-R-' || to_char(stamp AT TIME ZONE 'Asia/Kolkata', 'YYYY') || '-' || lpad(serial_no, greatest(4, length(serial_no)), '0');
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
