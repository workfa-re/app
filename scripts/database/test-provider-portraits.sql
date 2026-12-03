-- Run after provider_profile_photos in an isolated release database.
BEGIN;
SET LOCAL plpgsql.check_asserts=on;
CREATE TEMP TABLE portrait_fixture AS
  SELECT gen_random_uuid() AS provider, gen_random_uuid() AS seeker, gen_random_uuid() AS outsider, gen_random_uuid() AS job;
GRANT SELECT ON portrait_fixture TO authenticated;
INSERT INTO auth.users(id,email,email_confirmed_at,raw_user_meta_data)
  SELECT id,id::text || '@portrait.invalid',now(),'{}' FROM portrait_fixture f
  CROSS JOIN LATERAL (VALUES(f.provider),(f.seeker),(f.outsider)) AS people(id);
UPDATE public.profiles SET account_type='job_provider', provider_kind='private', street='Testweg', house_number='1', zip='00000', lat=0, lng=0, provider_verification_status='verified', provider_verified_at=now(), full_name='Fixture Provider', city='Teststadt', birthdate=(current_date-interval '40 years')::date WHERE id IN (SELECT provider FROM portrait_fixture UNION SELECT outsider FROM portrait_fixture);
UPDATE public.profiles SET account_type='job_seeker',birthdate=(current_date-interval '19 years')::date,full_name='Fixture',city='Teststadt' WHERE id=(SELECT seeker FROM portrait_fixture);
INSERT INTO public.guardian_relationships(child_id,guardian_id,status) SELECT seeker,outsider,'active' FROM portrait_fixture;
INSERT INTO public.jobs(id,posted_by,title,status,reach) SELECT job,provider,'Profile offer','open','extended' FROM portrait_fixture;

SET LOCAL ROLE authenticated;
DO $$
DECLARE f record; first_url text; second_url text; first_id uuid; second_id uuid; payload text := '/9j/4AAQ/9k='; blocked boolean; receipt jsonb;
BEGIN
  SELECT * INTO f FROM portrait_fixture;
  PERFORM set_config('request.jwt.claim.sub',f.provider::text,true);
  first_url := public.set_provider_portrait(NULL,payload);
  first_id := replace(split_part(first_url,'/',5),'.jpg','')::uuid;
  ASSERT public.read_provider_portrait(first_id)=payload;
  ASSERT (SELECT avatar_url=first_url FROM public.profiles WHERE id=f.provider);
  blocked := false;
  BEGIN PERFORM public.set_provider_portrait(NULL,payload); EXCEPTION WHEN serialization_failure THEN blocked := true; END;
  ASSERT blocked,'a stale client must never replace a newer photo';
  second_url := public.set_provider_portrait(first_url,payload);
  second_id := replace(split_part(second_url,'/',5),'.jpg','')::uuid;
  ASSERT second_url<>first_url AND public.read_provider_portrait(first_id) IS NULL;
  PERFORM set_config('request.jwt.claim.sub',f.seeker::text,true);
  ASSERT (SELECT avatar_url=second_url FROM public.get_visible_job_creator_summaries(ARRAY[f.job]) WHERE creator_id=f.provider);
  blocked := false;
  BEGIN PERFORM public.set_provider_portrait(NULL,payload); EXCEPTION WHEN insufficient_privilege THEN blocked:=true; END;
  ASSERT blocked,'only providers can write a portrait';
  blocked := false;
  BEGIN PERFORM * FROM public.provider_profile_photos; EXCEPTION WHEN insufficient_privilege THEN blocked:=true; END;
  ASSERT blocked,'photo directory must be private';
  ASSERT EXISTS(SELECT 1 FROM public.jobs j WHERE j.id=f.job AND j.posted_by=f.provider AND j.status='open' AND j.completed_at IS NULL AND (j.expires_at IS NULL OR j.expires_at>now()) AND j.reach='extended');
  receipt := public.submit_job_application(f.job,'Ich kann gern helfen.');
  ASSERT coalesce((receipt->>'ok')::boolean,false),receipt::text;
  ASSERT EXISTS(SELECT 1 FROM public.applications WHERE job_id=f.job AND user_id=f.seeker);
  ASSERT NOT EXISTS(SELECT 1 FROM public.jobs WHERE id=f.job AND status='open');
  PERFORM set_config('request.jwt.claim.sub',f.outsider::text,true);
  blocked := false;
  BEGIN PERFORM public.set_provider_portrait(second_url,NULL); EXCEPTION WHEN serialization_failure THEN blocked:=true; END;
  ASSERT blocked AND public.read_provider_portrait(second_id)=payload;
  PERFORM set_config('request.jwt.claim.sub',f.provider::text,true);
  ASSERT public.set_provider_portrait(second_url,NULL) IS NULL;
  ASSERT public.read_provider_portrait(second_id) IS NULL;
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$ BEGIN
  ASSERT NOT has_function_privilege(current_user,'public.set_provider_portrait(text,text)','execute');
  ASSERT public.read_provider_portrait(gen_random_uuid()) IS NULL;
END $$;
ROLLBACK;
