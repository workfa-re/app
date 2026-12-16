-- Shared queue. The room's actual host is independent of case processing.
-- Preserve old assignments as inert historical data. No changes to existing rows.
set local lock_timeout = '4s';
alter table ops_private.history add column actor_name text, add column appointment_at timestamptz;

-- Capture the staff name at the time of the decision, even if the account is later renamed.
-- The immutable actor id is the authoritative identity. Never copy a document into the log.
create function ops_private.record_review_context() returns trigger
language plpgsql set search_path = '' as $$
begin
 if (new.kind='reports' or not exists(select from ops_private.expert_requests er
     where er.id=new.item and er.applicant=new.actor)) and
     exists(select from public.user_system_roles u join public.system_roles r on r.id=u.role_id
            where u.user_id=new.actor and r.name in ('admin','moderator')) then
  select nullif(btrim(full_name),'') into new.actor_name from public.profiles where id=new.actor;
 end if;
 if new.kind='experts' and new.event in ('submit','resubmit','register','propose','reschedule','schedule','accept_proposal','host','confirm','met') then
  select coalesce(call_at,proposal_at) into new.appointment_at from ops_private.expert_requests where id=new.item;
 end if;
 return new;
end;
$$;
revoke all on function ops_private.record_review_context() from public,anon,authenticated,service_role;
create trigger record_review_context before insert on ops_private.history
 for each row execute function ops_private.record_review_context();

-- Initial application and actual attendance happen outside the staff API.
-- Log each once. Team intake already records its own 'register' event.
create function ops_private.record_interview_event() returns trigger
language plpgsql set search_path = '' as $$
begin
 if tg_table_name='expert_requests' then
   insert into ops_private.history(kind,item,actor,event,next_state)
     values('experts',new.id,new.applicant,'submit',new.status);
 else
   insert into ops_private.history(kind,item,actor,event,previous_state,next_state)
     values('experts',new.request_id,new.reviewer,'met','reviewing','reviewing');
 end if;
 return null;
end;
$$;
revoke all on function ops_private.record_interview_event() from public,anon,authenticated,service_role;
create trigger record_expert_submission after insert on ops_private.expert_requests
 for each row when (new.applicant=auth.uid()) execute function ops_private.record_interview_event();
create trigger record_expert_attendance after update of met_at on ops_private.expert_rooms
 for each row when (old.met_at is null and new.met_at is not null) execute function ops_private.record_interview_event();

-- Only the identified host with a fresh staff session and the applicant can enter.
create or replace function ops_private.interview(p_meeting uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('meetingId',r.id,'generation',r.generation,'requireOccupant',false,
  'canManage',false,'canInvite',false,'members','[]'::jsonb,'expert',true,'subject',e.subject,
  'expiresAt',r.starts_at+interval '30 minutes',
  'name',case when auth.uid()=r.reviewer then 'JobBridge-Team' else coalesce(nullif(split_part(trim(p.full_name),' ',1),''),'Nachhilfe') end)
 from ops_private.expert_rooms r join ops_private.expert_requests e on r.request_id=e.id and e.meeting_id=r.id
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
  version_in integer;
  before_event bigint;
  log_page jsonb;
  host_room ops_private.expert_rooms;
  action_note text := nullif(btrim(p_payload->>'note',E' \r\t\n'),'');
  today date := (now() at time zone 'Europe/Berlin')::date;
  school integer;
  ceiling_level integer;
  meeting_time timestamptz;
  room_id uuid;
  notify_event text;
  finish boolean;
  reply text:=nullif(btrim(p_payload->>'feedback',E' \r\t\n'),'');
  intake text:=coalesce(p_payload->>'method','manual');
  requested_class int;
  issued date;
  result jsonb;
  page_num integer;
  filter_in text;
  accepted boolean:=false;
  search_text text;
  view_in text;
  sort_in text;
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
    if (filter_in not in ('active','closed') and (kind_in<>'experts' or filter_in<>'meetings')) or page_num not between 0 and 1000000 then return invalid; end if;
    search_text:=lower(btrim(coalesce(p_payload->>'query','')));
    view_in:=coalesce(p_payload->>'view','all');
    sort_in:=coalesce(p_payload->>'sort','default');
    if length(search_text)>100 or sort_in not in ('default','asc','desc')
      or view_in not in ('all','receipt','safety','call','certificate','manual','proposed',
                         'user','message','conversation','job','reopen_request') then return invalid; end if;
    -- Apply search only to fields visible to this operator. A receipt must not provide
    -- an oracle for its owner, job title, meeting time or the moderator's decision.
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
        then 'withdrawn' else e.status end,e.created_at,e.subject,e.method,case when e.applicant<>me then p.full_name end,e.applicant=me
        from ops_private.expert_requests e join public.profiles p on p.id=e.applicant
        where kind_in='experts'
    ), entries as (
      select i.*, (i.status in ('open','reviewing','needs_info')) as active,
         coalesce(e.call_at,case when e.proposal_at>now() then e.proposal_at end) slot,
         e.proposal_at proposed
        from items i
        left join ops_private.expert_requests e on kind_in='experts' and not i.receipt and e.id=i.id
    ), filtered as (
      select * from entries where
        (search_text='' or strpos(lower(coalesce(label,'')),search_text)>0
         or (p_payload->'matches') ? reason or (p_payload->'matches') ? target)
        and case view_in
          when 'all' then true when 'receipt' then receipt
          when 'proposed' then proposed is not null
          when 'safety' then reason='safety' else target=view_in end
    ), selected as (
      select * from filtered where case filter_in
        when 'meetings' then active and slot is not null when 'closed' then not active else active end
    ), batch as (
      select * from selected order by
        case when sort_in='default' and filter_in<>'meetings' and active and reason='safety' then 0 else 1 end,
        case when sort_in='asc' or (sort_in='default' and active) then coalesce(case when filter_in='meetings' then slot end,created_at) end asc,
        coalesce(case when filter_in='meetings' then slot end,created_at) desc, id
      limit 25 offset (page_num*25)
    )
    select jsonb_build_object('active',(select count(*) from filtered where active),
      'meetings',(select count(*) from filtered where active and slot is not null),
      'closed',(select count(*) from filtered where not active),
      'items',coalesce((select jsonb_agg(
        -- A reporter only gets a receipt. Do not expose identifiers, evidence, assignments or decisions.
        case when b.receipt and kind_in='experts' then jsonb_build_object(
          'receipt',true,'target',b.target,'reason',b.reason,'created_at',b.created_at,'status',b.status)
        when b.receipt then jsonb_build_object(
          'receipt',true,'target',b.target,'reason',b.reason,'created_at',b.created_at,
          'status',case when b.active then 'received' else 'completed' end)
        when kind_in='experts' then (to_jsonb(b)-'receipt'-'proposed') || (
          select jsonb_build_object('callAt',e.call_at,'booking',e.booking,'proposalAt',e.proposal_at,
            'requested',e.requested_level,'attended',exists(select from ops_private.expert_rooms where id=e.meeting_id and met_at is not null))
          from ops_private.expert_requests e where e.id=b.id)
        else to_jsonb(b)-'receipt'-'proposed' end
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
    if intake not in ('manual','call') or length(action_note)>1200 then return invalid; end if;
    if intake='call' then
     requested_class:=(p_payload->>'level')::integer;
     if requested_class is null or requested_class not between 1 and 13 then return invalid; end if;
    end if;
    insert into ops_private.expert_requests(applicant,subject,method,requested_level)
      values(person,topic,intake,requested_class) returning id into ticket;
    insert into ops_private.history(kind,item,actor,event,next_state,note)
      values(kind_in,ticket,me,'register','open',action_note);
    perform ops_private.notify_expert(ticket,case when intake='call' then 'requested' else 'submitted' end);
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
      if p_action not in ('detail','inspect','history') then return conflict; end if;
      old_state:='withdrawn';
    end if;
  end if;
  -- Both readers can work. Serialize changes on the case row and reject stale edits.
  select revision into version_in from ops_private.work where kind=kind_in and item=ticket;
  version_in:=coalesce(version_in,0);
  if p_action in ('detail','inspect','history') then
    if p_action='inspect' then
      -- Ensure a subsequent applicant reply / change of desired time bumps the revision
      -- even on requests that were created before the first staff action.
      insert into ops_private.work(kind,item) values(kind_in,ticket) on conflict do nothing;
      insert into ops_private.history(kind,item,actor,event,previous_state,next_state)
       values(kind_in,ticket,me,'inspect',old_state,old_state);
    end if;
    if p_action='history' then
      before_event:=(p_payload->>'before')::bigint;
      if before_event is null or before_event<=0 then return invalid; end if;
    end if;
    -- Keyset pagination stays stable when another team member adds an entry.
    with batch as (
      select h.id,h.event,h.note,h.response,h.happened_at,h.highest_class,h.valid_until,
        h.previous_state,h.next_state,h.appointment_at,
        coalesce(h.actor_name,nullif(btrim(p.full_name),''),'Konto '||left(h.actor::text,8)) as actor,
        case when kind_in='reports' or h.actor<>expert.applicant then h.actor end as staff_id
        from ops_private.history h left join public.profiles p on p.id=h.actor
        where h.kind=kind_in and h.item=ticket and (before_event is null or h.id<before_event)
        order by h.id desc limit 51
    ), history as (select * from batch order by id desc limit 50)
    select jsonb_build_object('history', coalesce(jsonb_agg(to_jsonb(h)-'id' order by h.id desc),'[]'::jsonb),
       'before',case when (select count(*) from batch)>50 then min(h.id)::text end)
      into log_page from history h;
    if p_action='history' then return log_page; end if;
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
        'hostBusy',exists(select from ops_private.expert_rooms where id=expert.meeting_id and host_session is not null and reviewer<>me),
        'handover',(select note from ops_private.history where kind='experts' and item=ticket and event='register' order by id limit 1),
        'lastReply',(select case when event='reply' then response end from ops_private.history
           where kind='experts' and item=ticket and event not in ('inspect','claim','release','takeover','retry_mail') order by id desc limit 1),
        'mail',(select case when sent_at is not null then 'sent' when attempts>=6 and available_at<=now() then 'failed'
          else 'pending' end from ops_private.expert_mail
          where applicant=expert.applicant and (request_id=ticket or
           (request_id is null and expert.subject=any(topics) and created_at>=expert.created_at))
          and not obsolete and event<>'reminder' order by created_at desc limit 1),
        'image',case when p_action='inspect' and old_state in ('open','reviewing') then
          (select replace(encode(image,'base64'),E'\n','') from ops_private.expert_evidence
            where id=expert.evidence_id and applicant=expert.applicant and created_at>now()-interval '30 days') end,'issued',expert.proof_date,'until',expert.valid_until)
        into result from auth.users u left join public.profiles p on p.id=u.id where u.id=expert.applicant;
    end if;
    return result || log_page || jsonb_build_object('id',ticket,'status',old_state,'revision',version_in);
  end if;

  if version_in is distinct from (p_payload->>'revision')::integer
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
  if p_action='resume' and kind_in='experts' and old_state='needs_info' then
    new_state:='reviewing';
  elsif p_action='reopen' and admin_ok and old_state in ('dismissed','resolved','rejected','approved') then
    if kind_in='experts' then
      perform pg_advisory_xact_lock(hashtextextended(expert.applicant::text||expert.subject,0));
      if exists (select from ops_private.expert_requests e where e.applicant=expert.applicant
        and e.subject=expert.subject and e.id<>ticket and (e.status in ('open','reviewing','needs_info')
        or (e.status='approved' and e.valid_until>=today))) then return '{"error":"duplicate"}'; end if;
    end if;
    new_state:='reviewing';
  elsif old_state in ('open','reviewing') then
    if kind_in='reports' and p_action in ('resolved','dismissed') then new_state:=p_action;
    elsif kind_in='experts' and p_action='schedule' and expert.method='call' then
      if not ops_private.eligible(expert.applicant) or not guardian_private.can_apply(expert.applicant)
       then return '{"error":"ineligible"}'; end if;
      meeting_time:=case when p_payload->'startNow'='true'::jsonb then now() else (p_payload->>'callAt')::timestamptz end;
      if p_payload ? 'callUrl' or meeting_time is null then return invalid; end if;
      if p_payload->'startNow' is distinct from 'true'::jsonb then
        if not ops_private.interview_slot(meeting_time) or meeting_time=expert.call_at then return '{"error":"date"}'; end if;
        accepted:=coalesce(expert.proposal_at=meeting_time,false);
      end if;
      if p_payload->'acceptProposal'='true'::jsonb and not accepted then return conflict; end if;
      -- Serialize the overlap check across simultaneous bookings in different subjects.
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
      -- First authorized host to open the room binds it for the call. A colleague
      -- can cover an unopened booking, never join an already hosted private conversation.
      perform pg_advisory_xact_lock(hashtextextended('ops.interview.slots',0));
      select * into host_room from ops_private.expert_rooms
       where id=expert.meeting_id and request_id=ticket and ended_at is null
       and starts_at-interval '10 minutes'<=now() and starts_at+interval '30 minutes'>now() for update;
      if not found then return '{"error":"window"}'; end if;
      if host_room.reviewer<>me then
        if host_room.host_session is not null or host_room.met_at is not null then return conflict; end if;
        if exists(select from ops_private.expert_rooms rm join ops_private.expert_requests er on er.id=rm.request_id
          where rm.ended_at is null and er.id<>ticket and rm.starts_at<host_room.starts_at+interval '30 minutes'
           and rm.starts_at+interval '30 minutes'>host_room.starts_at and (rm.reviewer=me or er.applicant=me))
        then return '{"error":"overlap"}'; end if;
      end if;
      update ops_private.expert_rooms set reviewer=me,host_session=sid,host_until=now()+interval '5 minutes'
        where id=host_room.id returning id into room_id;
      insert into ops_private.history(kind,item,actor,event,previous_state,next_state)
        values(kind_in,ticket,me,'host',old_state,old_state);
      if host_room.host_session is null then
        update ops_private.work set revision=revision+1 where kind=kind_in and item=ticket;
      end if;
      return jsonb_build_object('meetingId',room_id,'revision',version_in+case when host_room.host_session is null then 1 else 0 end);
    elsif kind_in='experts' and p_action in ('cancel_meeting','missed') and expert.meeting_id is not null then
      if p_action='missed' and (expert.call_at>now() or exists(
        select from ops_private.expert_rooms where id=expert.meeting_id and met_at is not null)) then return invalid; end if;
      new_state:='reviewing';
    elsif kind_in='experts' and p_action in ('approved','rejected','needs_info') then
      new_state:=p_action;
      if p_action='approved' then
        if not ops_private.eligible(expert.applicant) or not guardian_private.can_apply(expert.applicant) then return '{"error":"ineligible"}'; end if;
        if (p_payload->'checked') is distinct from 'true'::jsonb then return invalid; end if;
        if expert.method='call' then
          ceiling_level:=(p_payload->>'level')::integer;
          if not exists(select from ops_private.expert_rooms where id=expert.meeting_id and request_id=ticket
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
  if length(action_note)>1200 or ((kind_in='reports' or p_action='rejected')
     and length(coalesce(action_note,''))<5) then return invalid; end if;
  if kind_in='reports' then
    update public.reports set status=new_state where id=ticket;
  else
    if length(reply)>400 or (p_action in ('needs_info','rejected') and reply is null) then return invalid; end if;
    finish:=p_action in ('schedule','cancel_meeting','missed','approved','rejected','needs_info','reopen');
    if finish and expert.meeting_id is not null then
      update ops_private.expert_rooms set ended_at=now() where id=expert.meeting_id;
      notify_event:='cancel_meeting';
    end if;
    if p_action='schedule' then
      insert into ops_private.expert_rooms(request_id,reviewer,starts_at)
       values(ticket,me,meeting_time) returning id into room_id;
      notify_event:=case when accepted then 'confirm' when expert.meeting_id is not null or expert.booking='reschedule' then 'changed' else 'schedule' end;
    elsif p_action in ('missed','approved','rejected','needs_info','reopen') then notify_event:=p_action;
    end if;
    update ops_private.expert_requests set status=new_state,school_year=school,proof_date=issued,
      approved_level=ceiling_level,
      feedback=case when p_action in ('approved','rejected','needs_info','schedule','cancel_meeting','missed') then reply
                    when p_action='reopen' then null else feedback end,
      booking=case when accepted then 'confirmed' when p_action='schedule' then 'scheduled'
                   when p_action='missed' then 'missed'
                   when notify_event='cancel_meeting' then 'cancelled'
                   when new_state<>'reviewing' and new_state<>'open' then null else booking end,
      proposal_at=case when p_action='schedule' or new_state in ('approved','rejected','needs_info') then null else proposal_at end,
      meeting_id=case when finish then room_id else meeting_id end,
      call_at=case when finish then meeting_time else call_at end,call_url=null,
      valid_until=(issued+interval '1 year')::date-1 where id=ticket;
    if notify_event is not null then perform ops_private.notify_expert(ticket,notify_event); end if;
  end if;
  insert into ops_private.work(kind,item,assigned,revision) values(kind_in,ticket,null,1)
    on conflict(kind,item) do update set assigned=null,revision=ops_private.work.revision+1;
  insert into ops_private.history(kind,item,actor,event,previous_state,next_state,note,highest_class,valid_until,response)
    values(kind_in,ticket,me,case when accepted then 'accept_proposal' else p_action end,old_state,new_state,action_note,ceiling_level,(issued+interval '1 year')::date-1,
      case when kind_in='experts' and p_action in ('approved','rejected','needs_info','schedule','cancel_meeting','missed')
        then reply end);
  return jsonb_build_object('id',ticket,'status',new_state);
exception when invalid_text_representation or datetime_field_overflow or invalid_datetime_format or numeric_value_out_of_range
  then return invalid;
end;
$$;
