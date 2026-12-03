-- Own the time stamps on transitions. A heartbeat is not an answer timestamp.
alter table public.chat_audio_calls add column answered_at timestamptz, add column ended_at timestamptz, add column ended_by uuid;
create function chat_media_private.stamp_call_history() returns trigger
language plpgsql set search_path='' as $$
begin
  if old.status='ringing' and new.status='active' then new.answered_at:=now(); end if;
  if old.status<>'ended' and new.status='ended' then
    new.ended_at:=case when public.chat_call_live(old) then now() else least(old.caller_seen, old.callee_seen) end;
    new.ended_by:=auth.uid();
  end if;
  return new;
end $$;
revoke all on function chat_media_private.stamp_call_history() from public,anon,authenticated;
create trigger stamp_call_history before update of status on public.chat_audio_calls
for each row when (new.status is distinct from old.status) execute function chat_media_private.stamp_call_history();
create index chat_call_history_thread on public.chat_audio_calls(coalesce(application_id,direct_thread_id),created_at desc,id desc);

create table chat_media_private.call_invitations(
  nonce uuid not null, creator uuid not null references public.profiles(id) on delete cascade,
  partner uuid not null references public.profiles(id) on delete cascade, kind text not null check(kind in ('audio','video')),
  thread_id uuid not null, starts_at timestamptz not null, created_at timestamptz not null default now(),
  state text not null default 'pending' check(state in ('pending','accepted','declined','cancelled')),
  job_message uuid unique references public.messages(id) on delete cascade,
  direct_message uuid unique references public.chat_direct_messages(id) on delete cascade,
  primary key(creator,nonce), check(num_nonnulls(job_message,direct_message)=1), check(creator<>partner)
);
alter table chat_media_private.call_invitations enable row level security;
revoke all on chat_media_private.call_invitations from public,anon,authenticated,service_role;
create index call_invites_thread on chat_media_private.call_invitations(thread_id,created_at desc);
create function public.chat_plan_call(p_thread uuid,p_nonce uuid,p_starts_at timestamptz,p_kind text) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); peer uuid:=public.chat_partner(p_thread); existing chat_media_private.call_invitations;
  direct boolean; receipt jsonb; msg uuid; body text;
begin
  if actor is null or peer is null or p_nonce is null or p_kind is null or p_kind not in ('audio','video') then raise exception 'Termin nicht verfügbar.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text||p_nonce::text,91509));
  select * into existing from chat_media_private.call_invitations where creator=actor and nonce=p_nonce;
  if found then
    if existing.thread_id<>p_thread or existing.starts_at is distinct from p_starts_at or existing.kind<>p_kind then raise exception 'Einladung wurde bereits verwendet.'; end if;
    return coalesce(existing.job_message,existing.direct_message);
  end if;
  if p_starts_at is null or p_starts_at<=now() or p_starts_at>now()+interval '1 year'
    or not public.chat_call_writable(p_thread) then raise exception 'Wähle einen zukünftigen Termin im offenen Chat.'; end if;
  select exists(select from public.chat_direct_threads where id=p_thread and actor in(person_a,person_b)) into direct;
  body:=case p_kind when 'video' then 'Videoanruf' else 'Telefonat' end ||' vorgeschlagen für '||
    to_char(p_starts_at at time zone 'Europe/Berlin','DD.MM.YYYY, HH24:MI')||' Uhr (Berlin).';
  -- A single ordinary message owns unread counts, the inbox preview and the existing notification.
  receipt:=case when direct then public.chat_direct_send(p_thread,p_nonce,body,null)
    else public.send_application_message(p_thread,body,p_nonce) end;
  msg:=(receipt->'message'->>'id')::uuid;
  if msg is null or (receipt->>'ok')::boolean is not true then raise exception 'Einladung konnte nicht gesendet werden.'; end if;
  insert into chat_media_private.call_invitations(nonce,creator,partner,kind,thread_id,starts_at,job_message,direct_message)
    values(p_nonce,actor,peer,p_kind,p_thread,p_starts_at,case when not direct then msg end,case when direct then msg end);
  return msg;
end $$;
create function public.chat_reply_call(p_thread uuid,p_message uuid,p_action text) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); item chat_media_private.call_invitations; target text;
begin
  select * into item from chat_media_private.call_invitations
    where thread_id=p_thread and (job_message=p_message or direct_message=p_message) and actor in(creator,partner) for update;
  if not found or public.chat_partner(p_thread) is null or not public.chat_call_writable(p_thread) then raise exception 'Einladung nicht verfügbar.'; end if;
  if exists(select from public.messages where id=item.job_message and deleted_at is not null)
    or exists(select from public.chat_direct_messages where id=item.direct_message and deleted_at is not null) then
    raise exception 'Einladung wurde gelöscht.';
  end if;
  target:=case when actor=item.partner and p_action='accept' then 'accepted'
               when actor=item.partner and p_action='decline' then 'declined'
               when actor=item.creator and p_action='cancel' then 'cancelled' end;
  if target is null then raise exception 'Diese Aktion ist nicht möglich.'; end if;
  if item.state=target then return; end if;
  if item.starts_at<now() or (item.state<>'pending' and not(item.state='accepted' and target in('cancelled','declined'))) then
    raise exception 'Der Termin hat sich geändert.'; end if;
  update chat_media_private.call_invitations set state=target where creator=item.creator and nonce=item.nonce;
end $$;
create function public.chat_call_events(p_thread uuid,p_before timestamptz default null,p_before_id uuid default null)
returns table(id uuid,event_type text,created_at timestamptz,kind text,outgoing boolean,state text,starts_at timestamptz,duration_seconds integer)
language sql stable security definer set search_path='' as $$
  with events as (
    select c.id,'call'::text,c.created_at,coalesce(c.rtc_kind,'audio'),c.caller=auth.uid(),
      case when c.answered_at is not null or c.callee_seen is not null then 'completed'
           when c.ended_by=c.callee then 'declined' else 'missed' end,
      null::timestamptz,case when c.answered_at is not null then greatest(0,floor(extract(epoch from
        coalesce(c.ended_at,least(c.caller_seen,c.callee_seen))-c.answered_at))::integer) end
    from public.chat_audio_calls c where coalesce(c.application_id,c.direct_thread_id)=p_thread
      and auth.uid() in(c.caller,c.callee) and not public.chat_call_live(c)
      and (p_before is null or (c.created_at,c.id)<(p_before,p_before_id))
    union all
    select coalesce(i.job_message,i.direct_message),'invitation',i.created_at,i.kind,i.creator=auth.uid(),i.state,i.starts_at,null
    from chat_media_private.call_invitations i
    left join public.messages m on m.id=i.job_message left join public.chat_direct_messages d on d.id=i.direct_message
    where i.thread_id=p_thread and auth.uid() in(i.creator,i.partner) and coalesce(m.deleted_at,d.deleted_at) is null
      and (p_before is null or (i.created_at,coalesce(i.job_message,i.direct_message))<(p_before,p_before_id))
  ) select * from events where public.chat_partner(p_thread) is not null order by 3 desc,1 desc limit 40;
$$;
revoke all on function public.chat_plan_call(uuid,uuid,timestamptz,text),public.chat_reply_call(uuid,uuid,text),public.chat_call_events(uuid,timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.chat_plan_call(uuid,uuid,timestamptz,text),public.chat_reply_call(uuid,uuid,text),public.chat_call_events(uuid,timestamptz,uuid) to authenticated;
