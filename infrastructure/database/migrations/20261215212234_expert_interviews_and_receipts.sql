-- Separate tutoring interviews from job chat. Only the assigned reviewer and applicant get access.
set local lock_timeout = '4s';
alter table ops_private.expert_requests
 add column meeting_id uuid,
 add column proposal_at timestamptz,
 add column booking text check(booking in ('scheduled','confirmed','reschedule','cancelled','missed'));

create table ops_private.expert_rooms (
 id uuid primary key default gen_random_uuid(),
 generation uuid not null unique default gen_random_uuid(),
 request_id uuid not null references ops_private.expert_requests on delete cascade,
 reviewer uuid not null,
 starts_at timestamptz not null,
 host_session uuid,
 host_until timestamptz,
 met_at timestamptz,
 ended_at timestamptz,
 swept_at timestamptz
);
create index expert_rooms_active on ops_private.expert_rooms(starts_at) where swept_at is null;
create index expert_rooms_request on ops_private.expert_rooms(request_id);

-- Store no address, photo, meeting token or staff notes. Resolve the confirmed address at delivery.
create table ops_private.expert_mail (
 id uuid primary key default gen_random_uuid(),
 applicant uuid not null references auth.users on delete cascade,
 request_id uuid references ops_private.expert_requests on delete cascade,
 topics text[] not null,
 event text not null,
 meeting uuid,
 starts_at timestamptz,
 ceiling_level smallint,
 valid_until date,
 created_at timestamptz not null default clock_timestamp(),
 available_at timestamptz not null default now(),
 attempts int not null default 0,
 lease uuid,
 sent_at timestamptz,
 obsolete boolean not null default false
);
create index expert_mail_due on ops_private.expert_mail(available_at) where sent_at is null and not obsolete;
create index expert_mail_status on ops_private.expert_mail(request_id,created_at desc);
alter table ops_private.expert_rooms enable row level security;
alter table ops_private.expert_mail enable row level security;
revoke all on ops_private.expert_rooms,ops_private.expert_mail from public,anon,authenticated,service_role;

create function ops_private.notify_expert(ticket uuid, cause text) returns void
language plpgsql set search_path='' as $$
declare r ops_private.expert_requests; topic text;
begin
 select * into strict r from ops_private.expert_requests where id=ticket;
 update ops_private.expert_mail set obsolete=true where request_id=ticket and sent_at is null and not obsolete;
 if cause is null then return; end if;
 insert into ops_private.expert_mail(applicant,request_id,topics,event,meeting,starts_at,ceiling_level,valid_until)
 values(r.applicant,ticket,array[r.subject],cause,r.meeting_id,coalesce(r.call_at,r.proposal_at),
   coalesce(r.approved_level,r.requested_level),r.valid_until);
 if cause in ('approved','rejected','needs_info','schedule','changed','missed','cancel_meeting','reopen')
    and auth.uid() is distinct from r.applicant then
  topic:='{"math":"Mathematik","german":"Deutsch","english":"Englisch","french":"Französisch","spanish":"Spanisch",
    "latin":"Latein","biology":"Biologie","chemistry":"Chemie","physics":"Physik","informatics":"Informatik",
    "history":"Geschichte","geography":"Erdkunde","politics":"Politik","economics":"Wirtschaft","music":"Musik","art":"Kunst"}'::jsonb->>r.subject;
  insert into public.notifications(user_id,type,title,body,data,category)
  values(r.applicant,'info',case cause
   when 'approved' then 'Nachhilfe freigegeben' when 'needs_info' then 'Rückfrage zum Nachweis'
   when 'rejected' then 'Antrag nicht freigegeben' when 'reopen' then 'Antrag wieder in Prüfung'
   when 'missed' then 'Gespräch verpasst' when 'cancel_meeting' then 'Gespräch abgesagt'
   when 'changed' then 'Neuer Gesprächstermin' else 'Videogespräch geplant' end,
   coalesce(topic,'Nachhilfe') || case when cause='approved' then ' · bis Klasse '||r.approved_level
     when r.call_at is not null then ' · '||to_char(r.call_at at time zone 'Europe/Berlin','DD.MM.YYYY, HH24:MI')||' Uhr (Berlin)'
     else ' · Details im Expertenbereich' end,
   jsonb_build_object('route','/app-home/profile/experts'),
   case when cause in ('schedule','changed','missed','cancel_meeting') then 'appointments' else 'system' end);
 end if;
 if cause in ('schedule','changed','confirm') and r.call_at>now()+interval '90 minutes' then
  insert into ops_private.expert_mail(applicant,request_id,topics,event,meeting,starts_at,ceiling_level,available_at)
  values(r.applicant,ticket,array[r.subject],'reminder',r.meeting_id,r.call_at,r.requested_level,r.call_at-interval '1 hour');
 end if;
end $$;
revoke all on function ops_private.notify_expert(uuid,text) from public,anon,authenticated,service_role;

-- A lease prevents concurrent workers from sending the same message. A stale ack never owns a new lease.
create function public.expert_dispatch(p_action text, p_id uuid default null, p_lease uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m ops_private.expert_mail; recipient text;
begin
 if p_action='next' then
  delete from ops_private.expert_mail where created_at<now()-interval '30 days'
    and (sent_at is not null or obsolete or attempts>=6);
  select * into m from ops_private.expert_mail
    where sent_at is null and not obsolete and attempts<6 and available_at<=now()
    order by available_at,created_at limit 1 for update skip locked;
  if not found then return null; end if;
  select u.email into recipient from auth.users u where u.id=m.applicant and u.email_confirmed_at is not null
    and u.deleted_at is null and not u.is_anonymous and (u.banned_until is null or u.banned_until<=now());
  if recipient is null or (m.meeting is not null and (m.starts_at+interval '30 minutes'<=now() or
      (m.event='reminder' and m.starts_at<=now()) or not exists(
       select from ops_private.expert_requests e where e.id=m.request_id and e.meeting_id=m.meeting and e.status='reviewing'))) then
    update ops_private.expert_mail set obsolete=true where id=m.id;
    return '{"skipped":true}';
  end if;
  update ops_private.expert_mail set lease=gen_random_uuid(),attempts=attempts+1,available_at=now()+interval '2 minutes'
    where id=m.id returning * into m;
  return jsonb_build_object('id',m.id,'lease',m.lease,'email',recipient,'event',m.event,'subjects',m.topics,
    'at',m.starts_at,'level',m.ceiling_level,'until',m.valid_until);
 elsif p_action in ('sent','failed') then
  update ops_private.expert_mail set lease=null,
    sent_at=case when p_action='sent' then now() end,
    available_at=now()+make_interval(mins=>(array[1,5,15,60,180,0])[attempts])
  where id=p_id and lease=p_lease and sent_at is null;
  return to_jsonb(found);
 elsif p_action='rooms' then
  return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'generation',generation,
    'expired',ended_at is not null or starts_at+interval '30 minutes'<=now())),'[]'::jsonb)
   from ops_private.expert_rooms where swept_at is null and
   (ended_at is not null or starts_at+interval '30 minutes'<=now() or
    (met_at is null and starts_at-interval '10 minutes'<=now() and host_session is not null)));
 elsif p_action='met' then
  update ops_private.expert_rooms set met_at=now() where id=p_id and generation=p_lease
    and ended_at is null and met_at is null and now() between starts_at-interval '10 minutes' and starts_at+interval '30 minutes';
  return to_jsonb(found);
 elsif p_action='swept' then
  update ops_private.expert_rooms set swept_at=now() where id=p_id and generation=p_lease
    and coalesce(ended_at,starts_at+interval '30 minutes')<=now()-interval '1 minute';
  return to_jsonb(found);
 end if;
 return null;
end $$;
revoke all on function public.expert_dispatch(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.expert_dispatch(text,uuid,uuid) to service_role;

-- No chat membership, invitation or sharing rights. The reviewer must enter via the staff gateway.
create function ops_private.interview(p_meeting uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('meetingId',r.id,'generation',r.generation,'requireOccupant',false,
  'canManage',false,'canInvite',false,'members','[]'::jsonb,'expert',true,'subject',e.subject,
  'expiresAt',r.starts_at+interval '30 minutes',
  'name',case when auth.uid()=r.reviewer then 'JobBridge-Team' else coalesce(nullif(split_part(trim(p.full_name),' ',1),''),'Nachhilfe') end)
 from ops_private.expert_rooms r join ops_private.expert_requests e on r.request_id=e.id and e.meeting_id=r.id
 join ops_private.work w on w.kind='experts' and w.item=e.id and w.assigned=r.reviewer
 join public.profiles p on p.id=e.applicant
 join auth.users u on u.id=r.reviewer and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
 where r.id=p_meeting and r.ended_at is null and e.status='reviewing' and e.method='call'
  and r.starts_at-interval '10 minutes'<=now() and r.starts_at+interval '30 minutes'>now()
  and ops_private.eligible(e.applicant) and guardian_private.can_apply(e.applicant)
  and exists(select from public.user_system_roles ur join public.system_roles sr on sr.id=ur.role_id
    where ur.user_id=r.reviewer and sr.name='admin')
  and (auth.uid()=e.applicant or (auth.uid()=r.reviewer and r.host_until>now() and exists(
    select from auth.sessions s join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id
    where s.id=r.host_session and s.user_id=r.reviewer and s.aal='aal2' and f.status='verified'
      and (s.not_after is null or s.not_after>now()) and s.created_at>now()-interval '1 hour')))
$$;
create function public.expert_interview(p_meeting uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select ops_private.interview(p_meeting) $$;
revoke all on function ops_private.interview(uuid),public.expert_interview(uuid) from public,anon;
grant execute on function ops_private.interview(uuid),public.expert_interview(uuid) to authenticated;

create or replace function ops_private.my_expertise(p_action text,p_data jsonb)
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
 proposal timestamptz;
 entry ops_private.expert_requests;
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
   proposal:=(p_data->>'proposalAt')::timestamptz;
   if proposal<=now() or proposal>now()+interval '90 days' then return '{"error":"date"}'; end if;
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
    call_at=null,call_url=null,meeting_id=null,booking=null,proposal_at=proposal,status='open',feedback=null,created_at=now()
    where applicant=me and subject=topic and status='needs_info' returning id into previous;
   if found then
    perform ops_private.notify_expert(previous,null);
    update ops_private.work set revision=revision+1,assigned=null where kind='experts' and item=previous;
    insert into ops_private.history(kind,item,actor,event,previous_state,next_state) values('experts',previous,me,'resubmit','needs_info','open');
   else
    insert into ops_private.expert_requests(applicant,subject,method,evidence_id,requested_level,proposal_at)
     values(me,topic,mode,evidence,target_level,proposal);
   end if;
  end loop;
  insert into ops_private.expert_mail(applicant,topics,event,ceiling_level,starts_at)
   values(me,topics,case when mode='call' then 'requested' else 'submitted' end,target_level,proposal);
 elsif p_action in ('confirm','reschedule','cancel_meeting','propose','withdraw') then
  perform pg_advisory_xact_lock(hashtextextended(me::text,0));
  select * into entry from ops_private.expert_requests where id=(p_data->>'id')::uuid and applicant=me
   and status in ('open','reviewing','needs_info') for update;
  if not found then return '{"error":"changed"}'; end if;
  if p_action<>'withdraw' then
   if not allowed and p_action<>'cancel_meeting' then return '{"error":"guardian"}'; end if;
   if entry.method<>'call' or entry.status='needs_info'
      or entry.meeting_id is distinct from (p_data->>'meetingId')::uuid
      or ((p_action='propose') is distinct from (entry.meeting_id is null))
      or (p_action='confirm' and (entry.booking='confirmed' or entry.call_at+interval '30 minutes'<=now()))
      or (p_action='cancel_meeting' and entry.call_at+interval '30 minutes'<=now())
      or exists(select from ops_private.expert_rooms where id=entry.meeting_id and met_at is not null)
    then return '{"error":"changed"}'; end if;
   if (select count(*) from ops_private.history h where actor=me and h.kind='experts'
     and h.event in ('propose','reschedule','cancel_meeting','confirm') and happened_at>now()-interval '1 day')>=32
    then return '{"error":"limit"}'; end if;
   if p_action in ('reschedule','propose') then
    proposal:=(p_data->>'proposalAt')::timestamptz;
    if proposal is null or proposal<=now() or proposal>now()+interval '90 days'
       or proposal=entry.call_at or proposal=entry.proposal_at then return '{"error":"date"}'; end if;
   end if;
   if p_action='confirm' then
    update ops_private.expert_requests set booking='confirmed' where id=entry.id;
   else
    update ops_private.expert_rooms set ended_at=now() where id=entry.meeting_id;
    update ops_private.expert_requests set booking=case when proposal is null then 'cancelled' else 'reschedule' end,
     proposal_at=proposal,call_at=null,meeting_id=null,call_url=null,feedback=null where id=entry.id;
   end if;
   update ops_private.work set revision=revision+1 where kind='experts' and item=entry.id;
   insert into ops_private.history(kind,item,actor,event,previous_state,next_state)
    values('experts',entry.id,me,p_action,entry.status,entry.status);
   perform ops_private.notify_expert(entry.id,p_action);
  else
  update ops_private.expert_rooms set ended_at=now() where id=entry.meeting_id;
  update ops_private.expert_requests set status='rejected',feedback='Von dir zurückgezogen.',meeting_id=null,proposal_at=null,booking=null,call_url=null,call_at=null
   where id=(p_data->>'id')::uuid and applicant=me and status in ('open','reviewing','needs_info') returning id into previous;
  if not found then return '{"error":"changed"}'; end if;
  update ops_private.work set revision=revision+1,assigned=null where kind='experts' and item=previous;
  insert into ops_private.history(kind,item,actor,event,previous_state,next_state) values('experts',previous,me,'withdraw',null,'rejected');
  perform ops_private.notify_expert(previous,'withdraw');
  end if;
 elsif p_action is distinct from 'list' then return invalid; end if;
 return jsonb_build_object('canSubmit',allowed,'requests',coalesce((
  select jsonb_agg(jsonb_build_object('id',id,'subject',subject,'method',method,'status',status,'feedback',case when method='certificate' and status in ('open','reviewing') and evidence_id is null
    then 'Das Bild ist abgelaufen. Zieh den Antrag zurück und reiche einen neuen Nachweis ein.' else feedback end,
   'level',approved_level,'until',valid_until,'active',status='approved' and valid_until>=today,
   'requested',requested_level,'callAt',call_at,'meetingId',case when status='reviewing' then meeting_id end,
   'proposalAt',proposal_at,'booking',booking,'createdAt',created_at,
   'expired',call_at+interval '30 minutes'<=now(),
   'withdrawn',status='rejected' and exists(select from ops_private.history h where h.kind='experts' and h.item=r.id and h.event='withdraw'),
   'attended',exists(select from ops_private.expert_rooms rm where rm.id=r.meeting_id and rm.met_at is not null))
   order by created_at desc,subject) from (
    select *,row_number() over(partition by subject order by created_at desc,id) n
    from ops_private.expert_requests where applicant=me
   ) r where n=1 or status in ('open','reviewing','needs_info') or (status='approved' and valid_until>=today)
 ),'[]'::jsonb));
exception when invalid_text_representation or datetime_field_overflow or invalid_datetime_format or invalid_parameter_value or numeric_value_out_of_range then return invalid;
end $$;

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
  room_id uuid;
  notify_event text;
  finish boolean;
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
    if (filter_in not in ('active','mine','closed') and (kind_in<>'experts' or filter_in<>'meetings')) or page_num not between 0 and 1000000 then return invalid; end if;
    with items as (
      select r.id,r.status,r.created_at,r.reason_code reason,r.target_type target,
        case when r.reporter_user_id is distinct from me then left(r.evidence_snapshot->>'job_title',100) end as label,
        (r.reporter_user_id is not distinct from me) as receipt
        from public.reports r where kind_in='reports'
          and r.reported_user_id is distinct from me
          and (r.target_type <> 'user' or r.target_id<>me)
      union all
      select e.id,case when e.status='rejected' and exists(
        select from ops_private.history h where h.kind='experts' and h.item=e.id and h.event='withdraw')
        then 'withdrawn' else e.status end,e.created_at,e.subject,e.method,p.full_name,e.applicant=me
        from ops_private.expert_requests e join public.profiles p on p.id=e.applicant
        where kind_in='experts'
    ), entries as (
      select i.*, (i.status in ('open','reviewing','needs_info')) as active,
         (select e.call_at from ops_private.expert_requests e where kind_in='experts' and not i.receipt and e.id=i.id) slot,
         coalesce(w.assigned=me,false) as mine, h.full_name as owner
        from items i left join ops_private.work w on not i.receipt and w.kind=kind_in and w.item=i.id
        left join public.profiles h on h.id=w.assigned
    ), selected as (
      select * from entries where case filter_in when 'mine' then active and mine
        when 'meetings' then active and slot is not null when 'closed' then not active else active end
    ), batch as (
      select * from selected order by case when filter_in='meetings' then slot end asc, case when active and reason='safety' then 0 else 1 end,
        case when active then created_at end asc, created_at desc, id
      limit 25 offset (page_num*25)
    )
    select jsonb_build_object('active',(select count(*) from entries where active),
      'meetings',(select count(*) from entries where active and slot is not null),
      'mine',(select count(*) from entries where active and mine),
      'closed',(select count(*) from entries where not active),
      'items',coalesce((select jsonb_agg(
        -- A reporter only gets a receipt. Do not expose identifiers, evidence, assignments or decisions.
        case when b.receipt and kind_in='experts' then jsonb_build_object(
          'receipt',true,'target',b.target,'reason',b.reason,'created_at',b.created_at,'status',b.status)
        when b.receipt then jsonb_build_object(
          'receipt',true,'target',b.target,'reason',b.reason,'created_at',b.created_at,
          'status',case when b.active then 'received' else 'completed' end)
        when kind_in='experts' then (to_jsonb(b)-'receipt') || (
          select jsonb_build_object('callAt',e.call_at,'booking',e.booking,'proposalAt',e.proposal_at,
            'requested',e.requested_level,'attended',exists(select from ops_private.expert_rooms where id=e.meeting_id and met_at is not null))
          from ops_private.expert_requests e where e.id=b.id)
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
    perform ops_private.notify_expert(ticket,'submitted');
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
    if old_state='rejected' and exists(select from ops_private.history h where h.kind='experts'
       and h.item=ticket and h.event='withdraw') then
      if p_action<>'detail' then return conflict; end if;
      old_state:='withdrawn';
    end if;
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
        'proposalAt',expert.proposal_at,'booking',expert.booking,
        'attended',exists(select from ops_private.expert_rooms where id=expert.meeting_id and met_at is not null),
        'mail',(select case when sent_at is not null then 'sent' when attempts>=6 and available_at<=now() then 'failed'
          else 'pending' end from ops_private.expert_mail
          where applicant=expert.applicant and (request_id=ticket or
           (request_id is null and expert.subject=any(topics) and created_at>=expert.created_at))
          and not obsolete and event<>'reminder' order by created_at desc limit 1),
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
  if kind_in='experts' and p_action='retry_mail' then
    update ops_private.expert_mail set attempts=0,available_at=now(),lease=null
    where id=(select id from ops_private.expert_mail
       where applicant=expert.applicant and (request_id=ticket or
        (request_id is null and expert.subject=any(topics) and created_at>=expert.created_at))
        and not obsolete and event<>'reminder' order by created_at desc limit 1)
      and sent_at is null and attempts>=6 and available_at<=now() and not obsolete;
    if not found then return conflict; end if;
    insert into ops_private.history(kind,item,actor,event,previous_state,next_state)
     values(kind_in,ticket,me,'retry_mail',old_state,old_state);
    return '{"ok":true}';
  end if;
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
      if not ops_private.eligible(expert.applicant) or not guardian_private.can_apply(expert.applicant)
       then return '{"error":"ineligible"}'; end if;
      meeting_time:=case when p_payload->'startNow'='true'::jsonb then now() else (p_payload->>'callAt')::timestamptz end;
      if meeting_time is null or meeting_time<now() or meeting_time>now()+interval '90 days'
         or p_payload ? 'callUrl' then return invalid; end if;
      -- Serialize the overlap check for both people, including concurrent claims on different subjects.
      perform pg_advisory_xact_lock(hashtextextended('ops.interview.slots',0));
      if exists(select from ops_private.expert_rooms rm join ops_private.expert_requests e on e.id=rm.request_id
          where rm.ended_at is null and e.id<>ticket and rm.starts_at<meeting_time+interval '30 minutes'
           and rm.starts_at+interval '30 minutes'>meeting_time
           and (rm.reviewer in (me,expert.applicant) or e.applicant in (me,expert.applicant)))
       then return '{"error":"overlap"}'; end if;
      new_state:='reviewing';
    elsif kind_in='experts' and p_action='host' and expert.meeting_id is not null then
      if not ops_private.eligible(expert.applicant) or not guardian_private.can_apply(expert.applicant)
        then return '{"error":"ineligible"}'; end if;
      update ops_private.expert_rooms set host_session=sid,host_until=now()+interval '5 minutes'
       where id=expert.meeting_id and reviewer=me and ended_at is null
       and starts_at-interval '10 minutes'<=now() and starts_at+interval '30 minutes'>now() returning id into room_id;
      if not found then return '{"error":"window"}'; end if;
      return jsonb_build_object('meetingId',room_id);
    elsif kind_in='experts' and p_action in ('cancel_meeting','missed') and expert.meeting_id is not null then
      if p_action='missed' and (expert.call_at>now() or exists(
        select from ops_private.expert_rooms where id=expert.meeting_id and met_at is not null)) then return invalid; end if;
      new_state:='reviewing';
    elsif kind_in='experts' and p_action in ('approved','rejected','needs_info') then
      new_state:=p_action;
      if p_action='needs_info' then own.assigned:=null; end if;
      if p_action='approved' then
        if not ops_private.eligible(expert.applicant) or not guardian_private.can_apply(expert.applicant) then return '{"error":"ineligible"}'; end if;
        if (p_payload->'checked') is distinct from 'true'::jsonb then return invalid; end if;
        if expert.method='call' then
          ceiling_level:=(p_payload->>'level')::integer;
          if not exists(select from ops_private.expert_rooms where id=expert.meeting_id and reviewer=me
                 and met_at is not null and ended_at is null)
            or expert.call_at is null or expert.call_at<now()-interval '30 days'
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
  elsif p_action in ('schedule','cancel_meeting','missed') and action_note is null then action_note:=case when p_action='schedule' then to_char(meeting_time at time zone 'Europe/Berlin','DD.MM.YYYY, HH24:MI')||' Uhr (Berlin)' end;
  elsif length(coalesce(action_note,'')) not between 5 and 1200 then return invalid; end if;
  if kind_in='reports' then
    update public.reports set status=new_state where id=ticket;
  else
    if length(reply)>400 or (expert.method<>'manual' and p_action in ('needs_info','rejected') and reply is null) then return invalid; end if;
    finish:=p_action in ('schedule','release','takeover','cancel_meeting','missed','approved','rejected','needs_info','reopen');
    if finish and expert.meeting_id is not null then
      update ops_private.expert_rooms set ended_at=now() where id=expert.meeting_id;
      notify_event:='cancel_meeting';
    end if;
    if p_action='schedule' then
      insert into ops_private.expert_rooms(request_id,reviewer,starts_at)
       values(ticket,me,meeting_time) returning id into room_id;
      notify_event:=case when expert.meeting_id is not null or expert.booking='reschedule' then 'changed' else 'schedule' end;
    elsif p_action in ('missed','approved','rejected','needs_info','reopen') then notify_event:=p_action;
    end if;
    update ops_private.expert_requests set status=new_state,school_year=school,proof_date=issued,
      approved_level=ceiling_level,
      feedback=case when p_action in ('approved','rejected','needs_info','schedule','cancel_meeting','missed') then reply
                    when p_action='reopen' then null else feedback end,
      booking=case when p_action='schedule' then 'scheduled'
                   when p_action='missed' then 'missed'
                   when notify_event='cancel_meeting' then 'cancelled'
                   when new_state<>'reviewing' and new_state<>'open' then null else booking end,
      proposal_at=case when p_action='schedule' or new_state in ('approved','rejected','needs_info') then null else proposal_at end,
      meeting_id=case when finish then room_id else meeting_id end,
      call_at=case when finish then meeting_time else call_at end,call_url=null,
      valid_until=(issued+interval '1 year')::date-1 where id=ticket;
    if notify_event is not null then perform ops_private.notify_expert(ticket,notify_event); end if;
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
