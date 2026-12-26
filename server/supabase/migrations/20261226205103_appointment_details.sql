-- Keep the existing ID allocation and score checks in the same transaction.
insert into public.wings(name) values
  ('Youth Wing'), ('Women Wing'), ('Students Wing'), ('Social Action Wing')
on conflict (name) do nothing;

alter table public.verifications add column if not exists appointment_remarks text;

create or replace function public.appoint_with_details(
  p_profile_id uuid, p_title text, p_wing_id int, p_wing_name text, p_remarks text
) returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  wing public.wings%rowtype;
  result jsonb;
begin
  if not coalesce(is_admin(), false) and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Admin required';
  end if;
  if length(p_remarks) > 4000 then raise exception 'Appointment remarks too long'; end if;
  if p_wing_name is not null then
    select * into strict wing from public.wings where name = p_wing_name;
  elsif p_wing_id is not null then
    select * into strict wing from public.wings where id = p_wing_id;
  end if;
  if (select count(*) from public.interview_questions where active) <> 16 then
    raise exception 'The interview requires 16 active questions';
  end if;
  result := public.appoint_candidate(p_profile_id, p_title, wing.id);
  update public.verifications set appointment_remarks = nullif(trim(p_remarks), '')
  where profile_id = p_profile_id;
  if not found then raise exception 'Could not save appointment remarks'; end if;
  return result || jsonb_build_object('wing_name', wing.name);
end;
$$;
revoke execute on function public.appoint_with_details(uuid,text,int,text,text) from public, anon;
grant execute on function public.appoint_with_details(uuid,text,int,text,text) to authenticated, service_role;
