-- Keep incomplete drafts separate from marks used by approve_applicant_tx.
create table public.interview_evaluations (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  draft jsonb,
  recommended_role text
);
alter table public.interview_evaluations enable row level security;
revoke all on public.interview_evaluations from public, anon, authenticated;
grant all on public.interview_evaluations to service_role;
grant select on public.interview_evaluations to authenticated;
create policy interview_admin_read on public.interview_evaluations for select to authenticated using (is_admin());
alter table public.verifications add column directory_contact jsonb;

create function public.save_evaluation(p_profile_id uuid, scores jsonb, p_draft boolean, p_role text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare result jsonb;
begin
  if not coalesce(is_admin(),false) and coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'Admin required';
  end if;
  perform 1 from profiles where id=p_profile_id for update;
  if p_draft then
    insert into interview_evaluations(profile_id,draft) values(p_profile_id,scores)
      on conflict(profile_id) do update set draft=excluded.draft;
    return jsonb_build_object('success',true,'is_complete',false);
  end if;
  result := save_scores(p_profile_id,scores);
  insert into interview_evaluations(profile_id,recommended_role) values(p_profile_id,p_role)
    on conflict(profile_id) do update set draft=null,recommended_role=excluded.recommended_role;
  return result || jsonb_build_object('recommendedRole',p_role);
end;
$$;
revoke execute on function public.save_evaluation(uuid,jsonb,boolean,text) from public,anon;
grant execute on function public.save_evaluation(uuid,jsonb,boolean,text) to authenticated,service_role;

create function public.appoint_with_contact(p_profile_id uuid, p_title text, p_wing_id int,
  p_wing_name text, p_remarks text, p_contact jsonb)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare result jsonb;
begin
  if not coalesce(is_admin(),false) and coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'Admin required';
  end if;
  perform 1 from profiles where id=p_profile_id for update;
  if exists (select 1 from interview_evaluations where profile_id=p_profile_id and draft is not null) then
    raise exception 'Save the current draft before approval.';
  end if;
  result := appoint_with_details(p_profile_id,p_title,p_wing_id,p_wing_name,p_remarks);
  -- The original allocator defaults to Administration when no wing was chosen.
  if p_wing_id is null and p_wing_name is null then
    update profiles set wing_id=null where id=p_profile_id;
    result := result || jsonb_build_object('wing_id',null);
  end if;
  update verifications set directory_contact=p_contact where profile_id=p_profile_id;
  if not found then raise exception 'Appointment contact was not saved'; end if;
  return result;
end;
$$;
revoke execute on function public.appoint_with_contact(uuid,text,int,text,text,jsonb) from public,anon;
grant execute on function public.appoint_with_contact(uuid,text,int,text,text,jsonb) to authenticated,service_role;

create view public.appointed_contacts with (security_invoker = true) as
  select p.id, p.full_name, p.status, p.tnv_id, p.appointment_title, p.blocked, w.name as wing_name, v.directory_contact
  from public.verifications v join public.profiles p on p.id=v.profile_id
  left join public.wings w on w.id=p.wing_id
  where p.status='approved' and p.blocked is not true and p.tnv_id is not null
    and p.appointment_title is not null and v.directory_contact->>'showInPublicDirectory'='true';
revoke all on public.appointed_contacts from public,anon,authenticated;
grant select on public.appointed_contacts to service_role;
