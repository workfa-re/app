-- Only for the disposable inbox setup.
alter table public.jobs add column category text default 'other';
alter table public.applications add column status text default 'submitted';
create type public.job_status as enum ('open','draft');
create table public.job_engagements(id uuid primary key, job_id uuid,seeker_id uuid);
create table public.job_appointments(engagement_id uuid,starts_at timestamptz,ends_at timestamptz,status text);
create function public.get_guardian_application_access() returns jsonb language sql as $$
 select jsonb_build_object('canApply',coalesce(current_setting('test.can_apply',true),'yes')='yes')
$$;
-- Match the public job RPC signatures so the wrapper is exercised with and without photos.
create function public.create_job_v2(uuid,text,text,numeric,text,text,public.job_status,text,text,float8,float8,text,text,text,boolean,text,float8,float8,text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare job uuid:=gen_random_uuid();
begin
 if not exists(select 1 from public.profiles where id=auth.uid() and account_type='job_provider') then return '{"ok":false}'; end if;
 insert into public.jobs(id,posted_by,title,category) values(job,auth.uid(),$2,$5);
 return jsonb_build_object('ok',true,'job_id',job);
end $$;
create function public.create_job_with_photos(jsonb,text[]) returns jsonb language sql as $$
 select public.create_job_v2(null,$1->>'p_title',null,null,$1->>'p_category',null,null,null,null,null,null,null,null,null,false,null,null,null,null)
$$;
create function public.update_owned_job_details(uuid,public.job_status,text,text,numeric,text,text,text,public.job_status,text,text,boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 update public.jobs set category=$6,title=$3 where id=$1 and posted_by=auth.uid();
 return jsonb_build_object('ok',found);
end $$;
create schema guardian_private;
create function guardian_private.can_apply(uuid) returns boolean language sql as $$
 select (public.get_guardian_application_access()->>'canApply')::boolean
$$;
create table public.notifications(user_id uuid,type text,title text,body text,data jsonb,category text);
revoke all on public.notifications from public,anon,authenticated;
