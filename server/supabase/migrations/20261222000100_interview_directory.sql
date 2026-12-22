begin;
update interview_questions set active=false where position not between 1 and 16;
insert into interview_questions(position, question_en, question_ta, hint, active) values
(1, 'Why do you want to serve as a Tamil Nadu Volunteers Leader?', 'தமிழ்நாடு தன்னார்வலர்களின் தலைமைப் பொறுப்பில் செயல்பட நீங்கள் ஏன் விரும்புகிறீர்கள்? இந்தப் பொறுப்பை சிறப்பாக மேற்கொள்ள உங்களிடம் உள்ள திறன்கள் மற்றும் பங்களிப்புகள் என்னென்ன?', 'Look for:
• Genuine motivation for social service
• Commitment beyond position or recognition
• Understanding of TNV''s vision
• Willingness to take responsibility
• Desire to create socially responsible citizens and grassroots leaders

"Leadership is not a position; it is a responsibility to serve."', true),
(2, 'What are the first three things you would do after receiving the appointment?', 'நியமனம் கிடைத்தவுடன் நீங்கள் முதலில் செய்யும் மூன்று முக்கியமான செயல்கள் என்ன?', 'Look for these 3 steps:
1. UNDERSTAND & ASSESS — Meet existing volunteers, understand local needs, strengths, challenges, and ongoing activities
2. ORGANISE & BUILD — Create a strong local volunteer network, identify potential leaders, assign responsibilities based on skills and interests
3. ACT & MEASURE — Start meaningful priority service activities, set clear targets, maintain transparency, measure real social impact

Key leadership quality: Listen first → Organise people → Take action → Create measurable impact.', true),
(3, 'What should a Tamil Nadu Volunteers Leader never do?', 'தமிழ்நாடு தன்னார்வலர்களின் தலைவர்களில் ஒருவராக நீங்கள் என்ன செய்யக்கூடாது?', 'Look for:
• Never misuse the organisation''s name, position, funds or resources
• Never use volunteers for personal, political or commercial benefit
• Never create false service records
• Never discriminate
• Never take credit for others'' work
• Never compromise transparency, trust or TNV values

Key principle: "Never use service for personal gain; use leadership to create more service."', true),
(4, 'Tell me about some social service activity that you personally carried out.', 'நீங்கள் நேரடியாக மேற்கொண்ட ஒரு சில சமூக சேவைப் பணியைப் பற்றி சொல்லுங்கள்?', 'Look for:
• Genuine personal experience
• Personal contribution
• Involvement of others where relevant
• Actual outcome
• Learning from the experience

"A real example."', true),
(5, 'How did you involve other people in that activity?', 'அந்த சமூக சேவைப் பணியில் மற்றவர்களை எவ்வாறு இணைத்து செயல்படச் செய்தீர்கள்?', 'Look for:
• How they identified the right people
• How they communicated the need
• How they assigned or coordinated roles
• How they motivated others to participate
• What collective outcome was achieved', true),
(6, 'How would you build and organise a volunteer team in your area?', 'உங்கள் பகுதியில் தன்னார்வலர் குழுவை எவ்வாறு உருவாக்கி ஒருங்கிணைப்பீர்கள்?', 'Look for:
• Identifying people interested in social service
• Creating volunteering opportunities
• Assigning responsibilities based on skills
• Training and mentoring
• Building a local team
• Developing future social leaders', true),
(7, 'Will you continue serving even without money or recognition? Why?', 'பணம் அல்லது பாராட்டு கிடைக்காவிட்டாலும் தொடர்ந்து சமூக சேவை செய்வீர்களா? ஏன்?', 'Look for:
• Genuine service mindset
• Commitment beyond personal benefit
• Consistency
• Willingness to serve without expecting recognition', true),
(8, 'How would you guide and develop a young volunteer into a leader?', 'ஒரு இளம் தன்னார்வலரை எவ்வாறு வழிநடத்தி, எதிர்காலத் தலைவராக உருவாக்குவீர்கள்?', 'Look for:
• Understanding their strengths
• Providing responsibility
• Mentoring
• Leading by example
• Allowing them to take decisions
• Encouraging initiative
• Creating independent future leaders', true),
(9, 'If you are given an area with no volunteers, how will you build the network and address a local social problem within 30 days?', 'தன்னார்வலர்கள் இல்லாத ஒரு பகுதியில் உங்களை நியமித்தால், அங்கு தன்னார்வலர் வலையமைப்பை எவ்வாறு உருவாக்கி, 30 நாட்களுக்குள் ஒரு உள்ளூர் சமூகப் பிரச்சினையை எவ்வாறு அணுகுவீர்கள்?', 'Look for:
• Identifying a genuine local problem
• Understanding the root cause
• Identifying people affected
• Finding potential volunteers
• Creating a small service opportunity
• Mobilising and training people
• Coordinating with relevant Government/NGO/local groups
• Achieving a measurable result

Key principle: Identify → Mobilise → Organise → Serve → Measure', true),
(10, 'How will you work with Government, NGOs and local organisations?', 'அரசு, தன்னார்வத் தொண்டு நிறுவனங்கள் (NGOs) மற்றும் உள்ளூர் அமைப்புகளுடன் எவ்வாறு இணைந்து பணியாற்றுவீர்கள்?', 'Look for:
• Respecting each stakeholder''s role
• Clear communication
• Effective coordination
• Connecting resources with genuine needs
• Avoiding duplication
• Transparency
• Working towards a common goal', true),
(11, 'Tell me about a time when you gave someone else an opportunity to lead.', 'வேறு ஒருவருக்கு தலைமை ஏற்கும் வாய்ப்பை வழங்கிய ஒரு அனுபவத்தைப் பற்றி சொல்லுங்கள்.', 'Look for:
• Identifying another person''s potential
• Giving them genuine responsibility
• Providing guidance without controlling them
• Allowing them to make decisions
• Supporting them when needed
• Recognising their contribution
• Helping them grow into an independent leader', true),
(12, 'If your team fails to achieve its target, what will you do?', 'உங்கள் குழு நிர்ணயித்த இலக்கை அடையத் தவறினால், நீங்கள் என்ன செய்வீர்கள்?', 'Look for:
• Taking responsibility
• Identifying the reason for failure
• Listening without blaming
• Learning from mistakes
• Creating a revised action plan
• Motivating the team towards the next target', true),
(13, 'How will you ensure that your team''s service is genuine and transparent?', 'உங்கள் குழுவின் சேவை உண்மையானதும் வெளிப்படையானதுமாக இருப்பதை எப்படி உறுதி செய்வீர்கள்?', 'Look for:
• Proper documentation
• Beneficiary verification
• Photographs/videos where appropriate
• Geo-tagging where applicable
• Activity and volunteer records
• Impact reporting
• Willingness for verification', true),
(14, 'How do you build positive working relationships with people who have different opinions or backgrounds?', 'உங்களுடன் மாறுபட்ட கருத்துகள் அல்லது வேறுபட்ட பின்னணியைக் கொண்டவர்களுடன் நல்ல ஒத்துழைப்புடன் எப்படி பணியாற்றுவீர்கள்?', 'Look for:
• Respecting different opinions
• Listening without prejudice
• Focusing on the common social goal
• Working collaboratively despite differences
• Avoiding personal conflicts
• Finding practical solutions through mutual understanding', true),
(15, 'How would you handle disagreements or conflicts within your team while keeping everyone focused on the common goal?', 'உங்கள் குழுவில் கருத்து வேறுபாடுகள் அல்லது முரண்பாடுகள் ஏற்பட்டால், அனைவரையும் ஒரே இலக்கை நோக்கி எவ்வாறு செயல்பட செய்வீர்கள்?', 'Look for:
• Listening to different perspectives
• Respecting differences
• Avoiding personal conflicts
• Finding common ground
• Solving issues through discussion
• Keeping the team focused on the social goal', true),
(16, 'Tell me about a social problem in your area that nobody is addressing. If we give you 30 days, what will you do?', 'உங்கள் பகுதியில் யாரும் கவனிக்காத ஒரு சமூகப் பிரச்சினையை சொல்லுங்கள். அதை சரிசெய்ய 30 நாட்கள் கொடுத்தால் என்ன செய்வீர்கள்?', 'Look for:
• Ability to identify a genuine local problem
• Understanding of the root cause
• Identifying affected people
• Practical 30-day action plan
• Volunteer mobilisation
• Government/NGO coordination
• Measurable outcome

Framework: Problem → Root Cause → People → Resources → Volunteers → Action → Result', true)
on conflict(position) do update set question_en=excluded.question_en,question_ta=excluded.question_ta,hint=excluded.hint,active=true;
alter table interview_scores add column if not exists tie_breaker boolean not null default false;
alter table profiles add column if not exists appointment_title text;
create or replace view interview_summary as select p.id,p.appointment_title,count(s.score)::int scored_count,sum(s.score)+case when bool_or(s.tie_breaker) then 0.5 else 0 end total_score from profiles p left join interview_scores s on p.id=s.profile_id and s.question_id in (select id from interview_questions where active) group by p.id;
revoke all on interview_summary from public,anon,authenticated;
grant select on interview_summary to service_role;
create or replace function save_scores(
    p_profile_id uuid,
    scores jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_admin_id uuid;
    v_item jsonb;
    v_question_id int;
    v_score numeric;
    v_note text;
    v_is_active boolean;
    v_total_score numeric(4,1);
    v_scored_count int;
    v_active_count int;
begin
    -- 1. Check caller is an admin
    if not coalesce(is_admin(),false) and coalesce(auth.role(),'') <> 'service_role' then
        raise exception 'Access denied: Admin role required to record scores';
    end if;

    -- 2. Identify scoring admin
    v_admin_id := auth.uid();
    if v_admin_id is null then
        select id into v_admin_id from profiles where role in ('master_admin', 'dept_admin') limit 1;
        if v_admin_id is null then
            v_admin_id := p_profile_id;
        end if;
    end if;

    -- 3. Check applicant profile exists
    if not exists (select 1 from profiles where id = p_profile_id) then
        raise exception 'Applicant profile % does not exist', p_profile_id;
    end if;

    -- 4. Validate input is a JSON array
    if jsonb_typeof(scores) <> 'array' then
        raise exception 'Scores input must be a JSON array of score objects';
    end if;

    -- 5. Iterate through score objects and validate each
    for v_item in select * from jsonb_array_elements(scores)
    loop
        v_question_id := (v_item->>'question_id')::int;
        if v_question_id is null then
            raise exception 'Each score object must include question_id';
        end if;

        -- Check score value: strictly 0, 0.5, or 1
        begin
            v_score := (v_item->>'score')::numeric;
        exception when others then
            raise exception 'Invalid score value: %. Score must be 0, 0.5, or 1', (v_item->>'score');
        end;

        if v_score is null or v_score not in (0, 0.5, 1) then
            raise exception 'Score value % is invalid. Score must be strictly 0, 0.5, or 1', v_score;
        end if;

        v_note := v_item->>'note';

        -- Verify question exists and is active
        select active into v_is_active
        from interview_questions
        where id = v_question_id;

        if v_is_active is null then
            raise exception 'Interview question % does not exist', v_question_id;
        end if;

        if not v_is_active then
            raise exception 'Interview question % is inactive and cannot be scored', v_question_id;
        end if;

        -- Upsert score (unambiguous column vs param names)
        insert into interview_scores (
            profile_id,
            question_id,
            score,
            note,
            scored_by,
            tie_breaker,
            updated_at
        ) values (
            p_profile_id,
            v_question_id,
            v_score,
            v_note,
            v_admin_id,
            coalesce((v_item->>'tie_breaker')::boolean,false),
            now()
        )
        on conflict (profile_id, question_id)
        do update set
            score = excluded.score, tie_breaker = excluded.tie_breaker,
            note = excluded.note,
            scored_by = excluded.scored_by,
            updated_at = now();
    end loop;

    -- 6. Compute running totals
    select coalesce(sum(s.score), 0) + case when bool_or(s.tie_breaker) then 0.5 else 0 end, count(*)
    into v_total_score, v_scored_count
    from interview_scores s
    join interview_questions q on q.id = s.question_id
    where s.profile_id = p_profile_id
      and q.active = true;

    select count(*)
    into v_active_count
    from interview_questions
    where active = true;

    return jsonb_build_object(
        'success', true,
        'profile_id', p_profile_id,
        'total_score', v_total_score,
        'scored_count', v_scored_count,
        'active_questions_count', v_active_count,
        'is_complete', (v_scored_count >= v_active_count and v_active_count > 0)
    );
end;
$$;

grant execute on function save_scores(uuid, jsonb) to authenticated, service_role;


revoke delete on interview_scores, call_logs, interview_questions from anon, authenticated;

CREATE OR REPLACE FUNCTION log_call(
    p_profile_id uuid,
    p_status text,
    p_notes text DEFAULT NULL,
    p_callback_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_admin_id uuid;
    v_log_id uuid;
    v_created_at timestamptz;
BEGIN
    -- Verify caller is admin
    IF NOT is_admin() AND coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role' THEN
        RAISE EXCEPTION 'Access denied: Admin role required to log calls';
    END IF;

    -- Validate status
    IF p_status NOT IN ('Attending', 'Not Attending', 'Postponed', 'No Answer') THEN
        RAISE EXCEPTION 'Invalid status. Must be Attending, Not Attending, Postponed, or No Answer';
    END IF;

    v_admin_id := auth.uid();
    IF v_admin_id IS NULL THEN
        SELECT id INTO v_admin_id FROM profiles WHERE role IN ('master_admin', 'dept_admin') LIMIT 1;
        IF v_admin_id IS NULL THEN
            v_admin_id := p_profile_id;
        END IF;
    END IF;

    INSERT INTO call_logs (
        profile_id,
        admin_id,
        status,
        notes, callback_at,
        created_at
    ) VALUES (
        p_profile_id,
        v_admin_id,
        p_status,
        p_notes, p_callback_at,
        now()
    )
    RETURNING id, created_at INTO v_log_id, v_created_at;

    RETURN jsonb_build_object(
        'success', true,
        'id', v_log_id,
        'profile_id', p_profile_id,
        'admin_id', v_admin_id,
        'status', p_status,
        'notes', p_notes, 'callback_at', p_callback_at,
        'created_at', v_created_at
    );
END;
$$;

GRANT EXECUTE ON FUNCTION log_call(uuid, text, text, timestamptz) TO authenticated, service_role;


-- Keep the legacy permission enum separate from the appointment label.
create or replace function appoint_candidate(p_profile_id uuid,p_title text,p_wing_id int)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  result jsonb;
  marks numeric;
begin
  if not coalesce(is_admin(),false) and coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'Admin required';
  end if;
  if nullif(trim(p_title),'') is null or length(p_title)>120 then raise exception 'Invalid designation'; end if;
  perform 1 from profiles where id=p_profile_id for update;
  result := approve_applicant_tx(p_profile_id,'volunteer'::app_role,p_wing_id);
  update profiles set appointment_title=p_title where id=p_profile_id;
  select total_score into marks from interview_summary where id=p_profile_id;
  update verifications set total_score=marks where profile_id=p_profile_id;
  return result || jsonb_build_object('role',p_title,'total_score',marks);
end;
$$;
revoke execute on function approve_applicant_tx(uuid,app_role,int) from public,anon,authenticated;
revoke execute on function appoint_candidate(uuid,text,int) from public,anon;
grant execute on function appoint_candidate(uuid,text,int) to authenticated,service_role;
revoke insert, update on interview_questions from anon,authenticated;
commit;
