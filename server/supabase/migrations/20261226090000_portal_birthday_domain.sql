create or replace function public.request_birthday_run() returns bigint
language plpgsql security invoker set search_path = '' as $$
declare job_id uuid;
begin
  delete from public.birthday_jobs where expires_at <= now();
  insert into public.birthday_jobs default values returning id into job_id;
  return net.http_post(
    url := 'https://volunteer.tamilnaduvolunteers.org/api/cron/birthdays',
    headers := jsonb_build_object('Authorization', 'Bearer ' || job_id::text, 'Content-Type', 'application/json'),
    body := '{}'::jsonb, timeout_milliseconds := 120000);
end;
$$;
revoke all on function public.request_birthday_run() from public, anon, authenticated, service_role;
