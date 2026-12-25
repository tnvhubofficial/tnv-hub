CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
CREATE INDEX IF NOT EXISTS profiles_member_search_idx ON public.profiles USING gin
    (full_name extensions.gin_trgm_ops, username extensions.gin_trgm_ops,
     email extensions.gin_trgm_ops, phone extensions.gin_trgm_ops, tnv_id extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS profiles_created_id_idx ON public.profiles (created_at, id);
CREATE INDEX IF NOT EXISTS profiles_approved_district_idx ON public.profiles (district_id, approved_at DESC NULLS LAST)
    WHERE status = 'approved' AND tnv_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS payments_paid_profile_idx ON public.payments (profile_id, paid_at DESC NULLS LAST)
    WHERE status = 'paid';

CREATE OR REPLACE VIEW public.admin_queue AS
SELECT
    p.id,
    p.full_name,
    p.username,
    p.email,
    p.phone,
    p.district_id,
    d.name AS district_name,
    p.aadhaar_last4,
    p.status AS application_status,
    p.status,
    p.role,
    p.wing_id,
    w.name AS wing_name,
    p.membership_paid,
    p.created_at,
    p.photo_path,
    p.affiliation,
    p.category,
    p.assembly_constituency,
    p.panchayat,
    p.occupation,
    p.preferred_designation,
    p.wing_to_join,
    p.department,
    p.mode_of_work,
    p.company_area,
    COALESCE(cl.status, CASE WHEN cl.outcome = 'attended' THEN 'Attending' WHEN cl.outcome = 'no_answer' THEN 'No Answer' WHEN cl.outcome = 'scheduled' THEN 'Postponed' ELSE 'Not Called' END) AS call_status,
    cl.created_at AS latest_call_at,
    COALESCE(cl.notes, cl.note) AS latest_call_note,
    cl.admin_id AS latest_caller_id,
    COALESCE(cl.attempts, 0::bigint) AS total_call_attempts,
    cl.callback_at AS latest_callback_at,
    p.blood_group,
    p.pincode,
    p.work_study_status,
    p.organization_name,
    p.employer_name,
    p.past_field_work,
    p.previous_experience,
    p.previous_experience AS previous_works,
    p.dob,
    p.tnv_id,
    v.approved_at,
    pay.paid_at AS membership_paid_at,
    p.blocked,
    p.blocked_at
FROM public.profiles p
LEFT JOIN public.districts d ON d.id = p.district_id
LEFT JOIN public.wings w ON w.id = p.wing_id
LEFT JOIN public.verifications v ON v.profile_id = p.id
LEFT JOIN (
    SELECT profile_id, max(paid_at) AS paid_at
    FROM public.payments WHERE status = 'paid'
    GROUP BY profile_id
) pay ON pay.profile_id = p.id
LEFT JOIN (
    SELECT DISTINCT ON (profile_id) profile_id, status, outcome, created_at, notes, note, admin_id, callback_at,
           count(*) OVER (PARTITION BY profile_id) AS attempts
    FROM public.call_logs
    ORDER BY profile_id, created_at DESC
) cl ON cl.profile_id = p.id;
