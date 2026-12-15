-- Preserve the existing private function, privileges, MFA and conflicts of interest.
-- Only the list projection changes. The subject of a report cannot see it.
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
    if topic is null or topic not in ('math','german','english')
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
        'level',expert.school_year-1,'issued',expert.proof_date,'until',expert.valid_until)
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
    elsif kind_in='experts' and p_action in ('approved','rejected','needs_info') then
      new_state:=p_action;
      if p_action='needs_info' then own.assigned:=null; end if;
      if p_action='approved' then
        school := (p_payload->>'schoolYear')::int;
        issued := (p_payload->>'proofDate')::date;
        if not ops_private.eligible(expert.applicant) then return '{"error":"ineligible"}'; end if;
        if school is null or school not between 2 and 13 or issued is null or issued>today
          or issued+interval '1 year'<=today or (p_payload->'checked') is distinct from 'true'::jsonb
          or coalesce(p_payload->>'grade','') not in ('1','2') then return invalid; end if;
      end if;
    end if;
  end if;
  if new_state is null then return conflict; end if;
  if p_action in ('claim','release') then action_note:=null;
  elsif length(coalesce(action_note,'')) not between 5 and 1200 then return invalid; end if;
  if kind_in='reports' then
    update public.reports set status=new_state where id=ticket;
  else
    update ops_private.expert_requests set status=new_state,school_year=school,proof_date=issued,
      valid_until=(issued+interval '1 year')::date-1 where id=ticket;
  end if;
  insert into ops_private.work(kind,item,assigned,revision) values(kind_in,ticket,own.assigned,1)
    on conflict(kind,item) do update set assigned=excluded.assigned,revision=ops_private.work.revision+1;
  insert into ops_private.history(kind,item,actor,event,previous_state,next_state,note,highest_class,valid_until)
    values(kind_in,ticket,me,p_action,old_state,new_state,action_note,school-1,(issued+interval '1 year')::date-1);
  return jsonb_build_object('id',ticket,'status',new_state);
exception when invalid_text_representation or datetime_field_overflow or invalid_datetime_format or numeric_value_out_of_range
  then return invalid;
end;
$$;
