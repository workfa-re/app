-- Disposable local Supabase only. Run before the real reporting and inbox migrations.
create table public.profiles(id uuid primary key references auth.users,full_name text,birthdate date,account_type text default 'job_seeker');
create table public.system_roles(id uuid primary key default gen_random_uuid(),name text unique);
create table public.user_system_roles(user_id uuid references auth.users,role_id uuid references public.system_roles,primary key(user_id,role_id));
insert into public.system_roles(name) values ('admin'),('moderator'),('analyst');
create table public.jobs(id uuid primary key,posted_by uuid,title text);
create table public.applications(id uuid primary key,user_id uuid,job_id uuid,message text,created_at timestamptz default now());
create table public.messages(id uuid primary key,application_id uuid,sender_id uuid,kind text,content text,created_at timestamptz default now(),edited_at timestamptz,deleted_at timestamptz);
create table public.conversation_reopen_requests(id uuid primary key,application_id uuid,requested_by uuid,recipient_id uuid,message text,created_at timestamptz,status text,closure_version int,response_reason text,resolved_at timestamptz,resolved_by uuid);
create table public.application_events(event_type text);
alter table public.application_events enable row level security;
create table public.reports(id uuid primary key default gen_random_uuid(),reporter_user_id uuid,target_type text,target_id uuid,reason_code text,details text,status text,created_at timestamptz default now(),application_id uuid,reported_user_id uuid,message_id uuid,reopen_request_id uuid,evidence_snapshot jsonb,evidence_captured_at timestamptz);
revoke all on all tables in schema public from public,anon,authenticated;
