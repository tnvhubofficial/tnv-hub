create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Only the scheduler can issue a one-time job. The portal consumes it atomically.
create table public.birthday_jobs (
  id uuid primary key default gen_random_uuid(),
  expires_at timestamptz not null default now() + interval '5 minutes'
);
alter table public.birthday_jobs enable row level security;
revoke all on public.birthday_jobs from public, anon, authenticated, service_role;
grant select, delete on public.birthday_jobs to service_role;

create function public.request_birthday_run() returns bigint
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
-- 02:30 UTC is 08:00 Asia/Kolkata all year.
select cron.schedule('tnv-birthdays-0800-ist', '30 2 * * *', 'select public.request_birthday_run()');
