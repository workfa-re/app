-- The applicant must propose a time for new or resubmitted interviews.
-- Existing requests and staff-assisted registration remain valid without a proposal.
set local lock_timeout = '4s';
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
   if proposal is null or not ops_private.interview_slot(proposal) then return '{"error":"date"}'; end if;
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
