-- One request per subject. Scans stay out of public tables, profiles, logs and inbox lists.
set local lock_timeout = '4s';
create function ops_private.subject_ok(topic text) returns boolean language sql immutable
set search_path = '' as $$ select coalesce(topic in ('math','german','english','french','spanish','latin','biology','chemistry','physics','informatics','history','geography','politics','economics','music','art'),false) $$;
revoke all on function ops_private.subject_ok(text) from public, anon, authenticated;
create table ops_private.expert_evidence (
 id uuid primary key default gen_random_uuid(),
 applicant uuid not null references auth.users on delete cascade,
 image bytea not null check(octet_length(image) between 128 and 600000),
 created_at timestamptz not null default now()
);
alter table ops_private.expert_evidence enable row level security;
revoke all on ops_private.expert_evidence from public,anon,authenticated,service_role;
alter table ops_private.expert_requests
 drop constraint expert_requests_subject_check, drop constraint expert_requests_check,
 add check (ops_private.subject_ok(subject)),
 add column method text not null default 'manual' check(method in ('manual','certificate','call')),
 add column evidence_id uuid references ops_private.expert_evidence on delete set null,
 add column requested_level smallint check(requested_level between 1 and 13),
 add column call_at timestamptz,
 add column call_url text,
 add column feedback text check(length(feedback)<=400),
 add column approved_level smallint check(approved_level between 1 and 13);
update ops_private.expert_requests set approved_level=school_year-1 where status='approved';
alter table ops_private.expert_requests add constraint approval_scope check (
 status<>'approved' or (valid_until is not null and proof_date is not null and approved_level is not null
 and case when method='call' then requested_level is not null and approved_level<=requested_level
          else school_year is not null and approved_level=school_year-1 end));
create unique index expert_pending on ops_private.expert_requests(applicant,subject) where status in ('open','reviewing','needs_info');
create index evidence_siblings on ops_private.expert_requests(evidence_id) where evidence_id is not null;

-- The last decision removes the shared original, even for a partial approval.
create function ops_private.dispose_evidence() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.evidence_id is not null and (new.evidence_id is distinct from old.evidence_id or new.status in ('approved','rejected')) then
  perform 1 from ops_private.expert_evidence where id=old.evidence_id for update;
  delete from ops_private.expert_evidence where id=old.evidence_id and not exists(
   select from ops_private.expert_requests where evidence_id=old.evidence_id and status in ('open','reviewing','needs_info'));
 end if;
 return null;
end $$;
revoke all on function ops_private.dispose_evidence() from public,anon,authenticated;
create trigger dispose_evidence after update of status,evidence_id on ops_private.expert_requests
 for each row execute function ops_private.dispose_evidence();

create function ops_private.my_expertise(p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 me uuid:=auth.uid();
 today date:=(now() at time zone 'Europe/Berlin')::date;
 topics text[];
 topic text;
 mode text:=p_data->>'method';
 evidence uuid;
 target_level int;
 photo bytea;
 previous uuid;
 allowed boolean;
 invalid constant jsonb:='{"error":"invalid"}';
begin
 if me is null or not ops_private.eligible(me) then return '{"error":"ineligible"}'; end if;
 allowed:=coalesce((public.get_guardian_application_access()->>'canApply')::boolean,false);
 if p_action='list' then
  delete from ops_private.expert_evidence where applicant=me and created_at<=now()-interval '30 days';
 end if;
 if p_action='submit' then
  if not allowed then return '{"error":"guardian"}'; end if;
  if mode is null or mode not in ('certificate','call') or jsonb_typeof(p_data->'subjects') is distinct from 'array' then return invalid; end if;
  select array_agg(distinct s order by s) into topics from jsonb_array_elements_text(p_data->'subjects') t(s);
  if coalesce(cardinality(topics),0) not between 1 and 16 then return invalid; end if;
  if mode='call' then
   target_level:=(p_data->>'level')::integer;
   if target_level is null or target_level not between 1 and 13 then return invalid; end if;
  else
   if coalesce(length(p_data->>'image'),0) not between 172 and 800000 then return invalid; end if;
   photo:=decode(p_data->>'image','base64');
   if octet_length(photo) not between 128 and 600000 or substring(photo for 3)<>decode('ffd8ff','hex')
    or substring(photo from octet_length(photo)-1)<>decode('ffd9','hex') then return invalid; end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text,0));
  if (select count(*) from ops_private.expert_requests where applicant=me and created_at>now()-interval '1 day')+cardinality(topics)>32
    or (select count(*) from ops_private.history h join ops_private.expert_requests e on e.id=h.item
     where applicant=me and h.event='resubmit' and h.happened_at>now()-interval '1 day')>32 then return '{"error":"limit"}'; end if;
  foreach topic in array topics loop
   if not ops_private.subject_ok(topic) then return invalid; end if;
   perform pg_advisory_xact_lock(hashtextextended(me::text||topic,0));
   perform 1 from ops_private.expert_requests where applicant=me and subject=topic and status in ('open','reviewing','needs_info') for update;
   if exists(select from ops_private.expert_requests where applicant=me and subject=topic and status in ('open','reviewing')) then return '{"error":"duplicate"}'; end if;
  end loop;
  if mode='certificate' then
   insert into ops_private.expert_evidence(applicant,image) values(me,photo) returning id into evidence;
  end if;
  foreach topic in array topics loop
   update ops_private.expert_requests set method=mode,requested_level=target_level,evidence_id=evidence,
    call_at=null,call_url=null,status='open',feedback=null,created_at=now()
    where applicant=me and subject=topic and status='needs_info' returning id into previous;
   if found then
    update ops_private.work set revision=revision+1,assigned=null where kind='experts' and item=previous;
    insert into ops_private.history(kind,item,actor,event,previous_state,next_state) values('experts',previous,me,'resubmit','needs_info','open');
   else
    insert into ops_private.expert_requests(applicant,subject,method,evidence_id,requested_level)
     values(me,topic,mode,evidence,target_level);
   end if;
  end loop;
 elsif p_action='withdraw' then
  update ops_private.expert_requests set status='rejected',feedback='Von dir zurückgezogen.',call_url=null,call_at=null
   where id=(p_data->>'id')::uuid and applicant=me and status in ('open','reviewing','needs_info') returning id into previous;
  if not found then return '{"error":"changed"}'; end if;
  update ops_private.work set revision=revision+1,assigned=null where kind='experts' and item=previous;
  insert into ops_private.history(kind,item,actor,event,previous_state,next_state) values('experts',previous,me,'withdraw',null,'rejected');
 elsif p_action is distinct from 'list' then return invalid; end if;
 return jsonb_build_object('canSubmit',allowed,'requests',coalesce((
  select jsonb_agg(jsonb_build_object('id',id,'subject',subject,'method',method,'status',status,'feedback',case when method='certificate' and status in ('open','reviewing') and evidence_id is null
    then 'Das Bild ist abgelaufen. Zieh den Antrag zurück und reiche einen neuen Nachweis ein.' else feedback end,
   'level',approved_level,'until',valid_until,'active',status='approved' and valid_until>=today,
   'requested',requested_level,'callAt',call_at,'callUrl',case when status='reviewing' and allowed then call_url end)
   order by created_at desc,subject) from (
    select *,row_number() over(partition by subject order by created_at desc,id) n
    from ops_private.expert_requests where applicant=me
   ) r where n=1 or status in ('open','reviewing','needs_info') or (status='approved' and valid_until>=today)
 ),'[]'::jsonb));
exception when invalid_text_representation or invalid_parameter_value or numeric_value_out_of_range then return invalid;
end $$;
create function public.my_expertise(p_action text,p_data jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$ select ops_private.my_expertise(p_action,p_data) $$;
revoke all on function ops_private.my_expertise(text,jsonb), public.my_expertise(text,jsonb) from public,anon;
grant execute on function ops_private.my_expertise(text,jsonb), public.my_expertise(text,jsonb) to authenticated;
-- Keep the existing authenticated create, payment, photo and update functions in charge.
alter table public.jobs add column tutor_subject text, add column tutor_level smallint;
create function ops_private.job_requirements() returns trigger language plpgsql security definer set search_path='' as $$
declare topic text:=nullif(current_setting('jobbridge.subject',true),'');
begin
 if new.category='tutoring' then
  if topic is not null then
   new.tutor_subject:=topic;
   new.tutor_level:=nullif(current_setting('jobbridge.level',true),'')::smallint;
  end if;
  if not ops_private.subject_ok(new.tutor_subject) or new.tutor_level is null or new.tutor_level not between 1 and 13 then
    raise exception 'TUTOR_REQUIREMENTS';
  end if;
 else
  new.tutor_subject:=null;
  new.tutor_level:=null;
 end if;
 if tg_op='UPDATE' and (old.tutor_subject,old.tutor_level) is distinct from (new.tutor_subject,new.tutor_level)
 and exists(select from public.applications where job_id=new.id) then raise exception 'TUTOR_SCOPE_LOCKED'; end if;
 return new;
end $$;
revoke all on function ops_private.job_requirements() from public,anon,authenticated;
create trigger tutor_requirements before insert or update of category,tutor_subject,tutor_level on public.jobs
 for each row execute function ops_private.job_requirements();

create function public.save_tutoring_job(p_fields jsonb,p_subject text,p_level integer,p_photos text[] default '{}')
 returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if auth.uid() is null or p_fields->>'p_category' is distinct from 'tutoring'
    or nullif(p_subject,'') is null or p_level is null or p_level not between 1 and 13 then
  return '{"ok":false,"error":"TUTOR_REQUIREMENTS"}';
 end if;
 perform set_config('jobbridge.subject',p_subject,true),set_config('jobbridge.level',p_level::text,true);
 if p_fields ? 'p_job_id' then
  return public.update_owned_job_details((p_fields->>'p_job_id')::uuid,(p_fields->>'p_expected_status')::public.job_status,
   p_fields->>'p_title',p_fields->>'p_description',(p_fields->>'p_wage_hourly')::numeric,'tutoring',
   p_fields->>'p_payment_type',p_fields->>'p_reach',(p_fields->>'p_status')::public.job_status,
   p_fields->>'p_job_kind',p_fields->>'p_recurrence_rule',(p_fields->>'p_continuity_preferred')::boolean);
 elsif cardinality(p_photos)>0 then
  return public.create_job_with_photos(p_fields,p_photos);
 end if;
 return public.create_job_v2((p_fields->>'p_market_id')::uuid,p_fields->>'p_title',p_fields->>'p_description',
      (p_fields->>'p_wage')::numeric,'tutoring',p_fields->>'p_payment_type',(p_fields->>'p_status')::public.job_status,
      p_fields->>'p_address_reveal_policy',p_fields->>'p_public_location_label',(p_fields->>'p_public_lat')::float8,
      (p_fields->>'p_public_lng')::float8,p_fields->>'p_reach',p_fields->>'p_job_kind',p_fields->>'p_recurrence_rule',
      (p_fields->>'p_continuity_preferred')::boolean,p_fields->>'p_address_full',(p_fields->>'p_private_lat')::float8,
      (p_fields->>'p_private_lng')::float8,p_fields->>'p_notes');
end $$;
revoke all on function public.save_tutoring_job(jsonb,text,int,text[]) from public,anon;
grant execute on function public.save_tutoring_job(jsonb,text,int,text[]) to authenticated;

create function ops_private.require_tutor() returns trigger language plpgsql security definer set search_path='' as $$
declare
 job uuid; person uuid; offer public.jobs%rowtype;
 on_day date:=(now() at time zone 'Europe/Berlin')::date;
begin
 if tg_table_name='applications' then
  if new.status not in ('submitted','negotiating','accepted','waitlisted') then return new; end if;
  if tg_op='UPDATE' and (old.job_id,old.user_id,old.status) is not distinct from (new.job_id,new.user_id,new.status) then return new; end if;
  job:=new.job_id; person:=new.user_id;
 else
  if new.status<>'scheduled' then return new; end if;
  select job_id,seeker_id into job,person from public.job_engagements where id=new.engagement_id;
  on_day:=greatest(on_day,(new.ends_at at time zone 'Europe/Berlin')::date);
 end if;
 select * into offer from public.jobs where id=job for share;
 if offer.category='tutoring' and (not ops_private.eligible(person) or not exists(
  select from ops_private.expert_requests e join public.profiles p on p.id=e.applicant
  where e.applicant=person and e.subject=offer.tutor_subject and e.status='approved'
   and e.valid_until>=on_day and e.approved_level>=offer.tutor_level
   and extract(year from age(on_day,p.birthdate)) between 14 and 20
 )) then raise exception 'EXPERT_REQUIRED' using errcode='42501'; end if;
 return new;
end $$;
revoke all on function ops_private.require_tutor() from public,anon,authenticated;
create trigger tutor_application before insert or update of job_id,user_id,status on public.applications
 for each row execute function ops_private.require_tutor();
create trigger tutor_appointment before insert or update of engagement_id,starts_at,ends_at,status on public.job_appointments
 for each row execute function ops_private.require_tutor();

-- Preserve the staff gateway, MFA, report handling and revision checks.
create or replace function ops_private.inbox(p_action text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  sid uuid := (auth.jwt()->>'session_id')::uuid;
  admin_ok boolean;
  mod_ok boolean;
  signed_in boolean;
  mfa_ok boolean;
  kind_in text := p_payload->>'kind';
  ticket uuid;
  person uuid;
  topic text;
  old_state text;
  new_state text;
  own ops_private.work;
  action_note text := nullif(btrim(p_payload->>'note',E' \r\t\n'),'');
  today date := (now() at time zone 'Europe/Berlin')::date;
  school integer;
  ceiling_level integer;
  meeting_time timestamptz;
  meeting_url text;
  reply text:=nullif(btrim(p_payload->>'feedback'),'');
  issued date;
  result jsonb;
  page_num integer;
  filter_in text;
  context_page integer;
  report public.reports;
  expert ops_private.expert_requests;
  evidence jsonb;
  denied constant jsonb := '{"error":"denied"}';
  invalid constant jsonb := '{"error":"invalid"}';
  conflict constant jsonb := '{"error":"changed"}';
begin
  if me is null or sid is null or not exists (
    select from ops_private.gateway g where g.key_digest =
      encode(sha256(convert_to(current_setting('request.headers',true)::jsonb->>'x-jobbridge-ops-key','UTF8')),'hex')
  ) then return denied; end if;
  select bool_or(r.name='admin'),bool_or(r.name='moderator') into admin_ok,mod_ok
    from public.user_system_roles ur join public.system_roles r on r.id=ur.role_id
    where ur.user_id=me;
  if (admin_ok or mod_ok) is not true then return denied; end if;
  select true, (s.aal='aal2' and auth.jwt()->>'aal'='aal2' and f.id is not null)
    into signed_in,mfa_ok
    from auth.sessions s join auth.users u on u.id=s.user_id
    left join auth.mfa_factors f on f.user_id=me and f.id=s.factor_id
      and f.factor_type='totp' and f.status='verified'
    where s.id=sid and s.user_id=me and (s.not_after is null or s.not_after>now())
      and s.created_at > now()-interval '1 hour' and u.deleted_at is null
      and u.email_confirmed_at is not null and not u.is_anonymous
      and (u.banned_until is null or u.banned_until<=now());
  if signed_in is not true then return denied; end if;
  if p_action='preflight' then return '{"ok":true}'; end if;
  if mfa_ok is not true then return denied; end if;
  if p_action='access' then
    return jsonb_build_object('role',case when admin_ok then 'admin' else 'moderator' end,
      'name',coalesce((select nullif(btrim(full_name),'') from public.profiles where id=me),'Team'));
  end if;
  if kind_in is null or kind_in not in ('reports','experts')
     or (kind_in='experts' and admin_ok is not true) then return denied; end if;
  if p_action='list' then
    if kind_in='experts' then
      delete from ops_private.expert_evidence where created_at<=now()-interval '30 days';
    end if;
    filter_in := coalesce(p_payload->>'filter','active');
    page_num := coalesce((p_payload->>'page')::integer,0);
    if filter_in not in ('active','mine','closed') or page_num not between 0 and 1000000 then return invalid; end if;
    with items as (
      select r.id,r.status,r.created_at,r.reason_code reason,r.target_type target,
        case when r.reporter_user_id is distinct from me then left(r.evidence_snapshot->>'job_title',100) end as label,
        (r.reporter_user_id is not distinct from me) as receipt
        from public.reports r where kind_in='reports'
          and r.reported_user_id is distinct from me
          and (r.target_type <> 'user' or r.target_id<>me)
      union all
      select e.id,e.status,e.created_at,e.subject,'school',p.full_name,false
        from ops_private.expert_requests e join public.profiles p on p.id=e.applicant
        where kind_in='experts' and e.applicant<>me
    ), entries as (
      select i.*, (i.status in ('open','reviewing','needs_info')) as active,
         coalesce(w.assigned=me,false) as mine, h.full_name as owner
        from items i left join ops_private.work w on not i.receipt and w.kind=kind_in and w.item=i.id
        left join public.profiles h on h.id=w.assigned
    ), selected as (
      select * from entries where case filter_in when 'mine' then active and mine
        when 'closed' then not active else active end
    ), batch as (
      select * from selected order by case when active and reason='safety' then 0 else 1 end,
        case when active then created_at end asc, created_at desc, id
      limit 25 offset (page_num*25)
    )
    select jsonb_build_object('active',(select count(*) from entries where active),
      'mine',(select count(*) from entries where active and mine),
      'closed',(select count(*) from entries where not active),
      'items',coalesce((select jsonb_agg(
        -- A reporter only gets a receipt. Do not expose identifiers, evidence, assignments or decisions.
        case when b.receipt then jsonb_build_object(
          'receipt',true,'target',b.target,'reason',b.reason,'created_at',b.created_at,
          'status',case when b.active then 'received' else 'completed' end)
        else to_jsonb(b)-'receipt' end
      ) from batch b),'[]'::jsonb)) into result;
    return result;
  end if;

  if p_action='register' then
    if kind_in<>'experts' then return denied; end if;
    topic:=p_payload->>'subject';
    if not ops_private.subject_ok(topic)
       or length(btrim(p_payload->>'email'))>254 then return invalid; end if;
    select u.id into person from auth.users u
      where lower(u.email)=lower(btrim(p_payload->>'email')) and u.deleted_at is null;
    if person is null or person=me or not ops_private.eligible(person) then return '{"error":"ineligible"}'; end if;
    perform pg_advisory_xact_lock(hashtextextended(person::text||topic,0));
    if exists (select from ops_private.expert_requests e where e.applicant=person and e.subject=topic
      and (e.status in ('open','reviewing','needs_info') or (e.status='approved' and e.valid_until>=today)))
    then return '{"error":"duplicate"}'; end if;
    insert into ops_private.expert_requests(applicant,subject) values(person,topic) returning id into ticket;
    insert into ops_private.history(kind,item,actor,event,next_state) values(kind_in,ticket,me,'register','open');
    return jsonb_build_object('id',ticket);
  end if;

  ticket := (p_payload->>'id')::uuid;
  if ticket is null then return invalid; end if;
  if kind_in='reports' then
    select * into report from public.reports where id=ticket for update;
    if not found or report.reporter_user_id=me or report.reported_user_id=me
      or (report.target_type='user' and report.target_id=me) then return denied; end if;
    old_state:=report.status;
  else
    select * into expert from ops_private.expert_requests where id=ticket for update;
    if not found or expert.applicant=me then return denied; end if;
    old_state:=expert.status;
  end if;
  select * into own from ops_private.work where kind=kind_in and item=ticket;
  if p_action='detail' then
    context_page:=coalesce((p_payload->>'contextPage')::integer,0);
    if context_page not between 0 and 1000000 then return invalid; end if;
    if kind_in='reports' then
      evidence:=coalesce(report.evidence_snapshot,'{}');
      with messages as (
        select m->>'content' body,m->>'created_at' ts,m->>'sender_id' sender,'message' source,idx
          from jsonb_array_elements(evidence->'conversation') with ordinality as x(m,idx)
        union all
        select m->>'message',m->>'created_at',m->>'requested_by','reopen',idx
          from jsonb_array_elements(evidence->'reopen_requests') with ordinality as x(m,idx)
      ), batch as (
        select case when length(body)>8000 then left(body,8000)||' … [gekürzt]' else body end as body,ts,source,sender=report.reported_user_id::text as reported
        from messages order by ts desc,source,idx desc limit 25 offset (context_page*25)
      )
      select jsonb_build_object('reason',report.reason_code,'target',report.target_type,
        'label',left(evidence->>'job_title',200),'created_at',report.created_at,'details',report.details,
        'targetId',report.target_id,'application',report.application_id,'reportedUser',report.reported_user_id,
        'captured',report.evidence_captured_at,'content',coalesce(evidence#>>'{message,content}',evidence#>>'{reopen_request,message}'),
        'total',(select count(*) from messages),'complete',evidence->'context_complete',
        'messages',coalesce((select jsonb_agg(to_jsonb(b)) from batch b),'[]'::jsonb)) into result;
    else
      select jsonb_build_object('reason',expert.subject,'target','school','label',p.full_name,
        'email',u.email,'eligible',ops_private.eligible(u.id),'created_at',expert.created_at,
        'level',expert.approved_level,'method',expert.method,'requested',expert.requested_level,
        'feedback',expert.feedback,'callAt',expert.call_at,
        'callUrl',case when own.assigned=me then expert.call_url end,
        'image',case when own.assigned=me and old_state='reviewing' then
          (select replace(encode(image,'base64'),E'\n','') from ops_private.expert_evidence
            where id=expert.evidence_id and applicant=expert.applicant and created_at>now()-interval '30 days') end,'issued',expert.proof_date,'until',expert.valid_until)
        into result from auth.users u left join public.profiles p on p.id=u.id where u.id=expert.applicant;
    end if;
    return result || jsonb_build_object('id',ticket,'status',old_state,
      'owner',(select full_name from public.profiles where id=own.assigned),
      'taken',own.assigned is not null,'mine',coalesce(own.assigned=me,false),
      'revision',coalesce(own.revision,0),
      'history',coalesce((select jsonb_agg(to_jsonb(t)) from (
        select h.event,h.note,h.happened_at,h.highest_class,h.valid_until,p.full_name as actor from ops_private.history h
          left join public.profiles p on p.id=h.actor
          where h.kind=kind_in and h.item=ticket order by h.id desc limit 50
      ) t),'[]'::jsonb));
  end if;

  if coalesce(own.revision,0) is distinct from (p_payload->>'revision')::integer
     or old_state is distinct from p_payload->>'status' then return conflict; end if;
  if p_action='claim' and old_state in ('open','reviewing','needs_info') and own.assigned is null then
    own.assigned:=me;
    new_state:='reviewing';
  elsif p_action='takeover' and old_state='reviewing' and own.assigned<>me and admin_ok then
    own.assigned:=me;
    new_state:='reviewing';
  elsif p_action='reopen' and admin_ok and old_state in ('dismissed','resolved','rejected','approved') then
    own.assigned:=me;
    if kind_in='experts' then
      perform pg_advisory_xact_lock(hashtextextended(expert.applicant::text||expert.subject,0));
      if exists (select from ops_private.expert_requests e where e.applicant=expert.applicant
        and e.subject=expert.subject and e.id<>ticket and (e.status in ('open','reviewing','needs_info')
        or (e.status='approved' and e.valid_until>=today))) then return '{"error":"duplicate"}'; end if;
    end if;
    new_state:='reviewing';
  elsif own.assigned=me and old_state='reviewing' then
    if p_action='release' then new_state:='open'; own.assigned:=null;
    elsif kind_in='reports' and p_action in ('resolved','dismissed') then new_state:=p_action;
    elsif kind_in='experts' and p_action='schedule' and expert.method='call' then
      meeting_time:=(p_payload->>'callAt')::timestamptz;
      meeting_url:=p_payload->>'callUrl';
      if meeting_time is null or meeting_time<=now() or meeting_time>now()+interval '90 days'
         or meeting_url is null or length(meeting_url)>1800
         or meeting_url !~ '^https://teams\.microsoft\.com/(meet/|l/meetup-join/)[a-zA-Z0-9._~%?=&+:/-]+$' then return invalid; end if;
      new_state:='reviewing';
    elsif kind_in='experts' and p_action in ('approved','rejected','needs_info') then
      new_state:=p_action;
      if p_action='needs_info' then own.assigned:=null; end if;
      if p_action='approved' then
        if not ops_private.eligible(expert.applicant) then return '{"error":"ineligible"}'; end if;
        if (p_payload->'checked') is distinct from 'true'::jsonb then return invalid; end if;
        if expert.method='call' then
          ceiling_level:=(p_payload->>'level')::integer;
          if expert.call_at is null or expert.call_at>now() or expert.call_at<now()-interval '30 days'
            or ceiling_level is null or ceiling_level not between 1 and expert.requested_level then return invalid; end if;
          issued:=(expert.call_at at time zone 'Europe/Berlin')::date;
        else
          school := (p_payload->>'schoolYear')::int;
          issued := (p_payload->>'proofDate')::date;
          if school is null or school not between 2 and 13 or issued is null or issued>today
            or issued+interval '1 year'<=today or coalesce(p_payload->>'grade','') not in ('1','2') then return invalid; end if;
          if expert.method='certificate' and not exists(select from ops_private.expert_evidence
            where id=expert.evidence_id and applicant=expert.applicant and created_at>now()-interval '30 days') then return invalid; end if;
          ceiling_level:=school-1;
        end if;
      end if;
    end if;
  end if;
  if new_state is null then return conflict; end if;
  if p_action in ('claim','release') then action_note:=null;
  elsif length(coalesce(action_note,'')) not between 5 and 1200 then return invalid; end if;
  if kind_in='reports' then
    update public.reports set status=new_state where id=ticket;
  else
    if length(reply)>400 or (expert.method<>'manual' and p_action='needs_info' and reply is null) then return invalid; end if;
    update ops_private.expert_requests set status=new_state,school_year=school,proof_date=issued,
      approved_level=ceiling_level,
      feedback=case when p_action in ('approved','rejected','needs_info','schedule') then reply
                    when p_action='reopen' then null else feedback end,
      call_at=case when p_action='schedule' then meeting_time when new_state in ('approved','rejected','needs_info') then null else call_at end,
      call_url=case when p_action='schedule' then meeting_url when new_state in ('approved','rejected','needs_info') then null else call_url end,
      valid_until=(issued+interval '1 year')::date-1 where id=ticket;
  end if;
  insert into ops_private.work(kind,item,assigned,revision) values(kind_in,ticket,own.assigned,1)
    on conflict(kind,item) do update set assigned=excluded.assigned,revision=ops_private.work.revision+1;
  insert into ops_private.history(kind,item,actor,event,previous_state,next_state,note,highest_class,valid_until)
    values(kind_in,ticket,me,p_action,old_state,new_state,action_note,ceiling_level,(issued+interval '1 year')::date-1);
  return jsonb_build_object('id',ticket,'status',new_state);
exception when invalid_text_representation or datetime_field_overflow or invalid_datetime_format or numeric_value_out_of_range
  then return invalid;
end;
$$;
