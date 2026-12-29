-- Run on a disposable database with the payment migration and minimal profile fixtures.
begin;
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  result jsonb;
  receipt text;
  renewed text;
  today date := (now() at time zone 'Asia/Kolkata')::date;
  version uuid;
begin
  insert into profiles(id) values (a),(b);
  result := submit_membership_receipt(a,'512345678901',null,'{"address":"Chennai","taxDeductionRequested":false}');
  assert result->>'status'='pending_verification' and not exists(select from payments where profile_id=a);
  result := review_membership_payment(b,'submit','512345678901');
  assert result->>'status'='409';
  result := review_membership_payment(a,'approve');
  receipt := result->>'receipt_no';
  assert receipt like 'M/RCP-%' and (select membership_paid from profiles where id=a);
  assert (select details->>'address' from membership_receipts where receipt_no=receipt)='Chennai';
  assert (review_membership_payment(a,'approve')->>'status')='409';
  perform review_membership_payment(a,'reject');
  assert not exists(select from payments where profile_id=a and status='paid');
  assert (review_membership_payment(a,'approve')->>'receipt_no')=receipt;
  -- Paid flag stays set when a Hub term reaches its anniversary.
  assert (review_membership_payment(a,'submit','612345678901')->>'status')='409';
  update payments set paid_at=((today - interval '1 year') at time zone 'Asia/Kolkata') where profile_id=a;
  assert (review_membership_payment(a,'approve')->>'status')='409';
  assert (review_membership_payment(a,'submit','512345678901')->>'status')='409';
  result := submit_membership_receipt(a,'612345678901',null,'{"address":"Madurai"}');
  assert result->>'status'='pending_verification';
  assert (review_membership_payment(a,'submit','712345678901')->>'status')='409';
  assert (review_membership_payment(a,'approve','512345678901')->>'status')='409';
  assert (review_membership_payment(a,'reject','612345678901',null,receipt)->>'status')='rejected';
  assert (select status from payments where receipt_no=receipt)='paid';
  result := submit_membership_receipt(a,'712345678901',null,'{"address":"Salem"}');
  assert result->>'status'='pending_verification';
  renewed := review_membership_payment(a,'approve','712345678901',null,receipt)->>'receipt_no';
  assert renewed is not null and renewed<>receipt;
  assert (select count(*) from payments where profile_id=a and status='paid')=2;
  assert (select details->>'address' from membership_receipts where receipt_no=receipt)='Chennai';
  assert (select details->>'address' from membership_receipts where receipt_no=renewed)='Salem';
  assert (review_membership_payment(a,'submit','812345678901')->>'status')='409';
  -- The active imported term wins even when its boolean flag is stale.
  update profiles set previous_membership_expiry=today+1,previous_payment_verified_on=today-400 where id=b;
  assert (review_membership_payment(b,'submit','812345678901')->>'status')='409';
  update profiles set membership_paid=true, previous_membership_expiry=today where id=b;
  assert (review_membership_payment(b,'submit','812345678901')->>'status')='pending_verification';
  assert (review_membership_payment(b,'approve')->>'status')='paid';
  assert (select previous_membership_expiry from profiles where id=b)=today;
  assert (review_membership_payment(b,'submit','912345678901')->>'status')='409';
  version := save_snapshot_if_current('test_donations',null,'[]');
  assert version is not null;
  assert save_snapshot_if_current('test_donations',null,'[]') is null;
  assert save_snapshot_if_current('test_donations',version,'[]') is not null;
end;
$$;
rollback;
