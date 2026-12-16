-- A requested class is a preference. Evidence and attendance are still mandatory.
set local lock_timeout = '4s';
alter table ops_private.expert_requests drop constraint approval_scope,
 add constraint approval_scope check (
   status<>'approved' or (valid_until is not null and proof_date is not null and approved_level is not null
     and case when method='call' then requested_level is not null
              else school_year is not null and approved_level < school_year end));

-- The report is loaded by inbox after the role, MFA and conflict-of-interest checks.
-- Never use an application or user id from the client to discover a conversation.
create function ops_private.report_application(r public.reports) returns uuid
language sql stable set search_path='' as $$
 select a.id from public.applications a join public.jobs j on j.id=a.job_id
 where a.id=r.application_id and r.target_type in ('user','conversation','message','reopen_request')
   and ((a.user_id=r.reporter_user_id and j.posted_by=r.reported_user_id)
     or (a.user_id=r.reported_user_id and j.posted_by=r.reporter_user_id))
   and case r.target_type when 'user' then r.target_id=r.reported_user_id
      when 'conversation' then r.target_id=a.id
      when 'message' then r.target_id=r.message_id
      when 'reopen_request' then r.target_id=r.reopen_request_id end
$$;
revoke all on function ops_private.report_application(public.reports) from public,anon,authenticated,service_role;

create function ops_private.report_context(r public.reports, page_no int, cutoff timestamptz)
returns jsonb language sql stable set search_path='' as $$
 with scope as materialized (
   select ops_private.report_application(r) app,coalesce(r.evidence_snapshot,'{}') evidence
 ), captured as (
   select 'message' source, entry as data
   from scope, lateral jsonb_array_elements(
     coalesce(evidence->'conversation','[]') ||
     case when jsonb_typeof(evidence->'message')='object' then jsonb_build_array(evidence->'message') else '[]' end
   ) entry
   union all
   select 'reopen',entry from scope, lateral jsonb_array_elements(
     coalesce(evidence->'reopen_requests','[]') ||
     case when jsonb_typeof(evidence->'reopen_request')='object' then jsonb_build_array(evidence->'reopen_request') else '[]' end
   ) entry
 ), live as (
   select 'message' source, m.id, m.created_at ts, m.sender_id sender, m.kind::text kind,
     case when m.deleted_at is null then m.content end body,
     jsonb_build_object('edited',m.edited_at,'deleted',m.deleted_at,'read',m.read_at,
       'photo',m.has_photo and m.deleted_at is null) meta
   from scope join public.messages m on m.application_id=scope.app and m.created_at<=cutoff
   union all
   select 'reopen',q.id,q.created_at,q.requested_by,'reopen',q.message,
     jsonb_build_object('status',q.status,'response',q.response_reason,'resolved',q.resolved_at,
       'resolvedBy',q.resolved_by,'version',q.closure_version)
   from scope join public.conversation_reopen_requests q on q.application_id=scope.app and q.created_at<=cutoff
   union all
   select 'call',c.id,c.created_at,c.caller,c.rtc_kind::text,null,
      jsonb_build_object('status',c.status,'answered',c.answered_at,'ended',c.ended_at,'endedBy',c.ended_by)
   from scope join public.chat_audio_calls c on c.application_id=scope.app and c.created_at<=cutoff
   where (c.caller=r.reporter_user_id and c.callee=r.reported_user_id)
      or (c.callee=r.reporter_user_id and c.caller=r.reported_user_id)
 ), combined as (
   select coalesce(l.id::text, c.data->>'id') id, coalesce(l.source,c.source) source,
     coalesce(l.ts,(c.data->>'created_at')::timestamptz) ts,
     coalesce(l.sender::text,c.data->>'sender_id',c.data->>'requested_by') sender,
     coalesce(l.kind,c.data->>'kind',c.source) kind,
     case when l.id is null then coalesce(c.data->>'content',c.data->>'message') else l.body end body,
     jsonb_strip_nulls(coalesce(l.meta,'{}') || jsonb_build_object(
       'savedOnly',l.id is null,'saved',c.data,'targeted',
       (coalesce(l.id::text,c.data->>'id')=r.target_id::text and r.target_type in ('message','reopen_request'))
     )) meta
   from live l full join captured c on c.source=l.source and c.data->>'id'=l.id::text
 ), chat as (
   select * from combined
   union all
   -- Some earlier chats stored the first message only on the application.
   select r.application_id::text,'application',coalesce(a.created_at,(evidence->>'application_created_at')::timestamptz),
     a.user_id::text,'application',coalesce(nullif(evidence->>'application_message',''),a.message),'{}'
   from scope left join public.applications a on a.id=scope.app
   where coalesce(nullif(evidence->>'application_message',''),nullif(a.message,'')) is not null
     and not exists(select from combined where kind='application')
 ), batch as (
   select *,sender=r.reported_user_id::text reported from chat
   order by ts desc nulls last,id desc,source limit 25 offset (page_no*25)
 )
 select jsonb_build_object(
   'reason',r.reason_code,'target',r.target_type,'created_at',r.created_at,'details',r.details,
   'targetId',r.target_id,'application',r.application_id,'reportedUser',r.reported_user_id,'reporterUser',r.reporter_user_id,
   'reportedName',(select nullif(btrim(full_name),'') from public.profiles where id=r.reported_user_id),
   'reporterName',(select nullif(btrim(full_name),'') from public.profiles where id=r.reporter_user_id),
   'label',coalesce(evidence->>'job_title',j.title),'job',coalesce(evidence->>'job_id',j.id::text),
   'captured',r.evidence_captured_at,'content',coalesce(evidence#>>'{message,content}',evidence#>>'{reopen_request,message}'),
   'targetAt',coalesce(evidence#>>'{message,created_at}',evidence#>>'{reopen_request,created_at}'),
   'cutoff',cutoff,'linked',scope.app is not null,
   'total',(select count(*) from chat),'complete',evidence->'context_complete',
   'messages',coalesce((select jsonb_agg((to_jsonb(b)-'meta')||b.meta order by b.ts desc nulls last,b.id desc,b.source)
                          from batch b),'[]'::jsonb))
 from scope left join public.applications a on a.id=scope.app left join public.jobs j on j.id=a.job_id
$$;
revoke all on function ops_private.report_context(public.reports,int,timestamptz) from public,anon,authenticated,service_role;

-- A combined receipt has no request_id. Match it to that submission, not a
-- later request for the same subject. No addresses, leases or message bodies.
create function ops_private.mail_log(e ops_private.expert_requests)
returns table(id uuid,event text,created_at timestamptz,sent_at timestamptz,attempts int,
              retry_at timestamptz,state text,can_resend boolean)
language sql stable set search_path='' as $$
 select m.id,m.event,m.created_at,m.sent_at,m.attempts,
   case when m.sent_at is null and m.attempts<6 and m.lease is null then m.available_at end,
   case when m.sent_at is not null then 'sent'
        when m.attempts>=6 and m.available_at<=now() then 'failed'
        when m.event='reminder' and m.attempts=0 and m.available_at>now() then 'scheduled'
        when m.created_at<now()-interval '2 minutes' and m.event<>'reminder' then 'delayed'
        else 'pending' end,
   m.event='confirm' and e.booking='confirmed' and e.status='reviewing' and e.meeting_id=m.meeting
     and e.call_at=m.starts_at and e.call_at>now() and m.sent_at<=now()-interval '2 minutes'
     and not exists(select from ops_private.expert_mail other where other.request_id=e.id
       and other.meeting=e.meeting_id and other.event='confirm' and other.id<>m.id)
 from ops_private.expert_mail m
 where m.applicant=e.applicant and not m.obsolete and (m.request_id=e.id or
    (m.request_id is null and e.subject=any(m.topics) and m.created_at>=e.created_at
     and not exists(select from ops_private.expert_requests later where later.applicant=e.applicant
       and later.subject=e.subject and later.created_at>e.created_at and later.created_at<=m.created_at)))
$$;
revoke all on function ops_private.mail_log(ops_private.expert_requests) from public,anon,authenticated,service_role;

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
  attachment text;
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
            'requested',e.requested_level,'level',e.approved_level,'attended',exists(select from ops_private.expert_rooms where id=e.meeting_id and met_at is not null))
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
    if intake='call' or nullif(p_payload->>'level','') is not null then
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
  if p_action='photo' then
    if kind_in<>'reports' then return denied; end if;
    select replace(encode(f.jpeg,'base64'),E'\n','') into attachment
    from public.messages m join public.chat_photo_files f on f.message_id=m.id
    where m.id=(p_payload->>'messageId')::uuid and m.application_id=ops_private.report_application(report)
      and m.sender_id in (report.reporter_user_id,report.reported_user_id)
      and m.has_photo and m.deleted_at is null;
    if not found then return denied; end if;
    insert into ops_private.history(kind,item,actor,event,previous_state,next_state)
       values(kind_in,ticket,me,'photo',old_state,old_state);
    return jsonb_build_object('jpeg',attachment);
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
      result:=ops_private.report_context(report, context_page,
        least(now(), (p_payload->>'cutoff')::timestamptz));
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
        'schoolYear',expert.school_year,
        'mail',(select state from ops_private.mail_log(expert) where event<>'reminder' order by created_at desc limit 1),
        'mailEvents',(select coalesce(jsonb_agg(to_jsonb(m)-'id' order by created_at desc),'[]')
                      from ops_private.mail_log(expert) m where state<>'scheduled'),
        'image',case when p_action='inspect' and old_state in ('open','reviewing') then
          (select replace(encode(image,'base64'),E'\n','') from ops_private.expert_evidence
            where id=expert.evidence_id and applicant=expert.applicant and created_at>now()-interval '30 days') end,'issued',expert.proof_date,'until',expert.valid_until)
        into result from auth.users u left join public.profiles p on p.id=u.id where u.id=expert.applicant;
    end if;
    return result || log_page || jsonb_build_object('id',ticket,'status',old_state,'revision',version_in);
  end if;

  if version_in is distinct from (p_payload->>'revision')::integer
     or old_state is distinct from p_payload->>'status' then return conflict; end if;
  if kind_in='experts' and p_action in ('retry_mail','resend_confirmation') then
    if p_action='resend_confirmation' then
      -- The locked request serializes two operators. One extra copy per confirmed room,
      -- with a fresh Message-ID, without another notification or reminder.
      if not exists(select from ops_private.mail_log(expert) where can_resend) then return conflict; end if;
      insert into ops_private.expert_mail(applicant,request_id,topics,event,meeting,starts_at,ceiling_level)
        values(expert.applicant,ticket,array[expert.subject],'confirm',expert.meeting_id,expert.call_at,expert.requested_level);
    else
      update ops_private.expert_mail set attempts=0,available_at=now(),lease=null
      where id=(select id from ops_private.mail_log(expert) where event<>'reminder' order by created_at desc limit 1)
         and sent_at is null and attempts>=6 and available_at<=now() and not obsolete;
      if not found then return conflict; end if;
    end if;
    insert into ops_private.history(kind,item,actor,event,previous_state,next_state)
      values(kind_in,ticket,me,p_action,old_state,old_state);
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
            or ceiling_level is null or ceiling_level not between 1 and 13 then return invalid; end if;
          issued:=(expert.call_at at time zone 'Europe/Berlin')::date;
        else
          school := (p_payload->>'schoolYear')::int;
          issued := (p_payload->>'proofDate')::date;
          if school is null or school not between 2 and 13 or issued is null or issued>today
            or issued+interval '1 year'<=today or coalesce(p_payload->>'grade','') not in ('1','2') then return invalid; end if;
          if expert.method='certificate' and not exists(select from ops_private.expert_evidence
            where id=expert.evidence_id and applicant=expert.applicant and created_at>now()-interval '30 days') then return invalid; end if;
          ceiling_level:=coalesce((p_payload->>'level')::integer,least(expert.requested_level,school-1));
          if ceiling_level not between 1 and school-1 then return invalid; end if;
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
  -- Older certificate clients sent no preference or the placeholder zero.
  target_level:=nullif((p_data->>'level')::integer,0);
  if target_level not between 1 and 13 or (mode='call' and target_level is null) then return invalid; end if;
  if mode='call' then
   proposal:=(p_data->>'proposalAt')::timestamptz;
   if proposal is null or not ops_private.interview_slot(proposal) then return '{"error":"date"}'; end if;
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
 elsif p_action='reply' then
  if not allowed then return '{"error":"guardian"}'; end if;
  if coalesce(length(btrim(p_data->>'message',E' \r\t\n')),0) not between 1 and 400 then return invalid; end if;
  select * into entry from ops_private.expert_requests where id=(p_data->>'id')::uuid and applicant=me
   and status='needs_info' for update;
  if not found or entry.feedback is distinct from p_data->>'question' then return '{"error":"changed"}'; end if;
  update ops_private.expert_requests set status='open',feedback=null where id=entry.id;
  update ops_private.work set revision=revision+1,assigned=null where kind='experts' and item=entry.id;
  insert into ops_private.history(kind,item,actor,event,previous_state,next_state,response)
   values('experts',entry.id,me,'reply','needs_info','open',btrim(p_data->>'message',E' \r\t\n'));
  perform ops_private.notify_expert(entry.id,'reply');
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
    if proposal is null or not ops_private.interview_slot(proposal)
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
   'grantedOn',case when status='approved' then (
     select (max(h.happened_at) at time zone 'Europe/Berlin')::date from ops_private.history h
      where h.kind='experts' and h.item=r.id and h.event='approved') end,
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
