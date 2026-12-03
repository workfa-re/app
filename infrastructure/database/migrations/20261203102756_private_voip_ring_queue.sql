-- Only server RPCs can claim work. The queue contains no credentials, tokens, names, or SDP.
create table chat_media_private.voip_ring_queue (
  call_id uuid primary key references public.chat_audio_calls(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '40 seconds'
);
create table chat_media_private.voip_ring_attempts (
  call_id uuid not null references chat_media_private.voip_ring_queue(call_id) on delete cascade,
  device uuid not null, lease uuid, retry_at timestamptz not null default now(),
  attempts smallint not null default 0, finished boolean not null default false,
  primary key (call_id, device)
);
create table chat_media_private.voip_worker_heartbeat (
  environment text primary key check(environment in ('sandbox','production')),
  last_seen timestamptz not null
);
alter table chat_media_private.voip_ring_queue enable row level security;
alter table chat_media_private.voip_ring_attempts enable row level security;
alter table chat_media_private.voip_worker_heartbeat enable row level security;
revoke all on chat_media_private.voip_ring_queue,chat_media_private.voip_ring_attempts,
  chat_media_private.voip_worker_heartbeat from public,anon,authenticated,service_role;

create or replace function public.chat_rtc_availability(p_application_id uuid,p_app_only boolean) returns text
language sql stable security definer set search_path='' as $$
  with peer as (select public.chat_partner(p_application_id) id where public.chat_call_writable(p_application_id)),
  known as (
    select d.ready and d.seen_at>now()-interval '45 seconds' ready from chat_media_private.devices d join peer on peer.id=d.owner_id
      where not p_app_only or d.platform='ios'
    union all
    select exists(select from chat_media_private.voip_worker_heartbeat h
      where h.environment=i.environment and h.last_seen>now()-interval '25 seconds')
      from chat_media_private.voip_installations i join peer on peer.id=i.owner_id where i.updated_at>now()-interval '90 days'
  ) select case when bool_or(ready) then 'available' when count(*)>0 then 'offline' else 'unknown' end from known;
$$;

create or replace function chat_media_private.enqueue_ring() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from chat_media_private.voip_installations where owner_id=new.callee and updated_at>now()-interval '90 days') then return new; end if;
  insert into chat_media_private.voip_ring_queue(call_id) values(new.id) on conflict do nothing;
  begin
    perform realtime.send('{}'::jsonb,'wake','jobbridge-server:voip',true);
  exception when others then
    -- The committed queue is sufficient for the worker's fallback poll.
    raise warning 'JobBridge ringing wakeup unavailable (%)',sqlstate;
  end;
  return new;
end $$;
drop function chat_media_private.push_settings();

-- Reserve the wakeup topic even if another application-level broadcast policy is broadened.
do $$
declare guard text := '(select realtime.topic()) is distinct from ''jobbridge-server:voip''';
begin
  -- Also guard raw stored broadcast rows when the Realtime version persists their topic.
  if exists(select from information_schema.columns where table_schema='realtime' and table_name='messages' and column_name='topic') then
    guard := guard || ' and topic is distinct from ''jobbridge-server:voip''';
  end if;
  execute format('create policy voip_worker_private_topic on realtime.messages as restrictive for all to anon,authenticated using (%1$s) with check (%1$s)',guard);
end $$;

create function chat_media_private.cancel_ring() returns trigger language plpgsql security definer set search_path='' as $$
begin
  delete from chat_media_private.voip_ring_queue where call_id=new.id;
  return new;
end $$;
create trigger chat_rtc_cancel_queued_push after update of status on public.chat_audio_calls
  for each row when (old.status='ringing' and new.status<>'ringing') execute function chat_media_private.cancel_ring();

-- The service has no participant JWT. Independently recheck both membership and conversation state.
create function chat_media_private.ringable(c public.chat_audio_calls) returns boolean language sql stable set search_path='' as $$
  select c.rtc_kind is not null and c.status='ringing' and public.chat_call_live(c) and (
    exists(select from public.applications a join public.jobs j on j.id=a.job_id
      where a.id=c.application_id and a.is_primary and a.conversation_state='open' and a.status in ('submitted','negotiating','accepted')
        and (a.user_id,j.posted_by) in ((c.caller,c.callee),(c.callee,c.caller)))
    or exists(select from public.chat_direct_threads t where t.id=c.direct_thread_id and not t.blocked_a and not t.blocked_b
      and (t.person_a,t.person_b)=(least(c.caller,c.callee),greatest(c.caller,c.callee)))
  );
$$;

create function public.chat_voip_ring_claim(p_environments text[]) returns table(call_id uuid,device uuid,lease uuid)
language plpgsql security definer set search_path='' as $$
begin
  if coalesce(cardinality(p_environments),0) not between 1 and 2 or array_position(p_environments,null) is not null
    or not p_environments <@ array['sandbox','production']::text[] then raise exception 'Invalid APNs environments'; end if;
  insert into chat_media_private.voip_worker_heartbeat(environment,last_seen)
    select distinct e,now() from unnest(p_environments) e
    on conflict(environment) do update set last_seen=excluded.last_seen;
  delete from chat_media_private.voip_ring_queue where expires_at<=now();
  insert into chat_media_private.voip_ring_attempts(call_id,device)
    select q.call_id,i.device from chat_media_private.voip_ring_queue q join public.chat_audio_calls c on c.id=q.call_id
    cross join lateral (select k.device,k.environment from chat_media_private.voip_installations k
      where k.owner_id=c.callee and (c.callee_device is null or k.device=c.callee_device)
        and k.updated_at>now()-interval '90 days' order by k.updated_at desc,k.device limit 8) i
    where chat_media_private.ringable(c) and i.environment=any(p_environments)
    on conflict on constraint voip_ring_attempts_pkey do nothing;
  return query
    with candidates as (
      select a.call_id,a.device from chat_media_private.voip_ring_attempts a
      join public.chat_audio_calls c on c.id=a.call_id
      join chat_media_private.voip_installations i on i.owner_id=c.callee and i.device=a.device
      where not a.finished and a.retry_at<=now() and a.attempts<3 and i.environment=any(p_environments)
        and (c.callee_device is null or i.device=c.callee_device) and i.updated_at>now()-interval '90 days' and chat_media_private.ringable(c)
      order by c.created_at,a.device limit 16 for update of a skip locked
    ) update chat_media_private.voip_ring_attempts a set lease=gen_random_uuid(),retry_at=now()+interval '16 seconds',attempts=a.attempts+1
      from candidates k where (a.call_id,a.device)=(k.call_id,k.device) returning a.call_id,a.device,a.lease;
end $$;

create function public.chat_voip_ring_target(p_call uuid,p_device uuid,p_lease uuid)
returns table(owner_id uuid,device uuid,token text,environment text,name text,kind text)
language sql stable security definer set search_path='' as $$
  select i.owner_id,i.device,i.token,i.environment,coalesce(nullif(p.company_name,''),nullif(p.full_name,''),'JobBridge'), c.rtc_kind
  from chat_media_private.voip_ring_attempts a join public.chat_audio_calls c on c.id=a.call_id
  join chat_media_private.voip_installations i on (i.owner_id,i.device)=(c.callee,a.device)
  join public.profiles p on p.id=c.caller
  where a.call_id=p_call and a.device=p_device and a.lease=p_lease and not a.finished and a.retry_at>now()
    and (c.callee_device is null or i.device=c.callee_device) and i.updated_at>now()-interval '90 days' and chat_media_private.ringable(c);
$$;

create function public.chat_voip_ring_finish(p_call uuid,p_device uuid,p_lease uuid,p_outcome text,p_expired_digest text default null)
returns void language plpgsql security definer set search_path='' as $$
begin
  if p_outcome not in ('sent','expired','retry','skip') or p_outcome is null then raise exception 'Invalid result'; end if;
  update chat_media_private.voip_ring_attempts set finished=(p_outcome<>'retry'),lease=null,retry_at=now()+interval '2 seconds'
    where call_id=p_call and device=p_device and lease=p_lease and not finished;
  if found and p_outcome='expired' and p_expired_digest is not null then
    delete from chat_media_private.voip_installations i using public.chat_audio_calls c
      where c.id=p_call and i.owner_id=c.callee and i.device=p_device
        and encode(sha256(convert_to(i.token,'UTF8')),'hex')=p_expired_digest;
  end if;
end $$;

revoke all on function chat_media_private.cancel_ring(),chat_media_private.ringable(public.chat_audio_calls) from public,anon,authenticated,service_role;
revoke all on function public.chat_voip_ring_claim(text[]),public.chat_voip_ring_target(uuid,uuid,uuid),
  public.chat_voip_ring_finish(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.chat_voip_ring_claim(text[]),public.chat_voip_ring_target(uuid,uuid,uuid),
  public.chat_voip_ring_finish(uuid,uuid,uuid,text,text) to service_role;

-- No HTTP dispatcher remains. Targets and token removal now require a live claim.
drop function public.chat_voip_dispatch_targets(uuid),public.chat_voip_drop_token(uuid,uuid,text);
