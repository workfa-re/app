-- Ordinary APNs alerts have their own tokens, preferences and delivery semantics.
-- A notification and a channel delivery are shared with the existing bell/email model.
alter table public.notification_preferences add column push_preview text not null default 'private'
  check (push_preview in ('private','sender','full'));
create table notification_private.apns_devices (
  endpoint_id uuid primary key references notification_private.channel_endpoints(id) on delete cascade,
  device uuid not null, environment text not null check(environment in ('sandbox','production')),
  token text not null check(token ~ '^[0-9a-f]{64,200}$'), refreshed_at timestamptz not null default now(),
  unique(environment,token)
);
create table notification_private.chat_mutes (
  owner_id uuid references public.profiles(id) on delete cascade, kind text check(kind in ('job','direct')),
  conversation uuid not null, primary key(owner_id,kind,conversation)
);
create table notification_private.apns_targets (
  id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references notification_private.deliveries(id) on delete cascade,
  endpoint_id uuid not null references notification_private.channel_endpoints(id) on delete cascade,
  status text not null default 'ready' check(status in ('ready','leased','dispatching','sent','failed','skipped','unknown')),
  available_at timestamptz not null, lease uuid, attempts smallint not null default 0,
  unique(delivery_id,endpoint_id)
);
create index apns_targets_work on notification_private.apns_targets(available_at,id) where status in ('ready','leased','dispatching');
create table notification_private.apns_worker_heartbeat (
  environment text primary key check(environment in ('sandbox','production')), last_seen timestamptz not null
);
alter table notification_private.apns_worker_heartbeat enable row level security;
alter table notification_private.apns_devices enable row level security;
alter table notification_private.apns_targets enable row level security;
alter table notification_private.chat_mutes enable row level security;
revoke all on notification_private.apns_devices,notification_private.apns_targets,notification_private.chat_mutes,notification_private.apns_worker_heartbeat from public,anon,authenticated,service_role;

create function public.chat_push_register(p_device uuid,p_token text,p_environment text,p_owner uuid,p_previous_token text default null) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); ep uuid; lock_id bigint;
begin
  if actor is null or actor is distinct from p_owner or p_device is null or p_environment is null
    or p_environment not in ('sandbox','production') or p_token is null or p_token !~ '^[0-9a-f]{64,200}$' or (p_previous_token is not null and p_previous_token !~ '^[0-9a-f]{64,200}$')
    then raise exception 'Gerät nicht verfügbar.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text||p_environment,7561));
  for lock_id in select distinct hashtextextended(t,7562) from unnest(array[p_token,p_previous_token]) t where t is not null order by 1
  loop perform pg_advisory_xact_lock(lock_id);end loop;
  delete from notification_private.channel_endpoints e using notification_private.apns_devices d
    where d.endpoint_id=e.id and d.environment=p_environment and (d.token=p_token or (d.device=p_device and d.token=p_previous_token))
      and (e.user_id<>actor or d.device<>p_device);
  insert into notification_private.channel_endpoints(user_id,channel,endpoint_reference,consented_at,verified_at)
    values(actor,'push','apns:'||p_environment||':'||p_device::text,now(),now())
    on conflict (user_id,channel,endpoint_reference) do update set revoked_at=null,verified_at=now(),consented_at=coalesce(channel_endpoints.consented_at,now())
    returning id into ep;
  insert into notification_private.apns_devices(endpoint_id,device,environment,token) values(ep,p_device,p_environment,p_token)
    on conflict(endpoint_id) do update set token=excluded.token,refreshed_at=now();
  delete from notification_private.channel_endpoints where id in (
    select d.endpoint_id from notification_private.apns_devices d join notification_private.channel_endpoints e on e.id=d.endpoint_id
    where e.user_id=actor and d.environment=p_environment and d.endpoint_id<>ep
    order by d.refreshed_at desc,d.endpoint_id offset 7
  );
end $$;
create function public.chat_push_unregister(p_device uuid,p_owner uuid) returns void language sql security definer set search_path='' as $$
  delete from notification_private.channel_endpoints e using notification_private.apns_devices d
    where d.endpoint_id=e.id and e.user_id=auth.uid() and p_owner=auth.uid() and d.device=p_device;
$$;
create function public.chat_push_preferences() returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('enabled',coalesce(p.push_enabled,false),'preview',coalesce(p.push_preview,'private'))
  from (select auth.uid() id) me left join public.notification_preferences p on p.user_id=me.id where me.id is not null;
$$;
create function public.chat_push_set_preferences(p_enabled boolean,p_owner uuid) returns void language sql security definer set search_path='' as $$
  insert into public.notification_preferences(user_id,push_enabled) select auth.uid(),p_enabled where p_owner=auth.uid()
  on conflict(user_id) do update set push_enabled=excluded.push_enabled,updated_at=now();
$$;
create function public.chat_push_set_preview(p_preview text,p_owner uuid) returns void language sql security definer set search_path='' as $$
  insert into public.notification_preferences(user_id,push_preview) select auth.uid(),p_preview where p_owner=auth.uid()
  on conflict(user_id) do update set push_preview=excluded.push_preview,updated_at=now();
$$;
create function public.chat_push_thread_muted(p_conversation uuid,p_kind text) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from notification_private.chat_mutes where owner_id=auth.uid() and kind=p_kind and conversation=p_conversation);
$$;
create function public.chat_push_set_thread_muted(p_conversation uuid,p_kind text,p_muted boolean,p_owner uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  if p_owner is distinct from auth.uid() or auth.uid() is null or p_muted is null or not coalesce((
    (p_kind='job' and public.is_application_participant(p_conversation,auth.uid())) or
    (p_kind='direct' and exists(select from public.chat_direct_threads where id=p_conversation and auth.uid() in(person_a,person_b))))
    ,false) or p_kind is null then raise exception 'Chat nicht verfügbar.';end if;
  if p_muted then
    insert into notification_private.chat_mutes values(auth.uid(),p_kind,p_conversation) on conflict do nothing;
  else
    delete from notification_private.chat_mutes where owner_id=auth.uid() and kind=p_kind and conversation=p_conversation;
  end if;
end $$;

create function notification_private.direct_message_notice() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.notifications(user_id,type,title,body,data)
    select case when t.person_a=new.sender_id then t.person_b else t.person_a end,'message','Neue Nachricht',
      'Du hast eine neue Direktnachricht.',jsonb_build_object('route','/app-home/activities/contacts?thread='||t.id::text,
        'direct_thread_id',t.id,'message_id',new.id,'sender_id',new.sender_id)
    from public.chat_direct_threads t where t.id=new.thread_id and new.sender_id in(t.person_a,t.person_b) and not(t.blocked_a or t.blocked_b);
  return new;
end $$;
create trigger direct_chat_notification after insert on public.chat_direct_messages for each row execute function notification_private.direct_message_notice();
create trigger direct_chat_notification_read after update of read_at,deleted_at on public.chat_direct_messages for each row
when ((old.read_at is null and new.read_at is not null) or (old.deleted_at is null and new.deleted_at is not null))
execute function notification_private.sync_chat_read();

create function notification_private.apns_allowed_at(p public.notification_preferences) returns timestamptz language plpgsql stable set search_path='' as $$
declare wall timestamp; until_date date; zone text:=coalesce(p.timezone,'Europe/Berlin');
begin
  if p.quiet_hours_start is null or p.quiet_hours_end is null then return now();end if;
  begin wall:=now() at time zone zone; exception when invalid_parameter_value then zone:='Europe/Berlin';wall:=now() at time zone zone;end;
  if p.quiet_hours_start < p.quiet_hours_end then
    if wall::time < p.quiet_hours_start or wall::time >= p.quiet_hours_end then return now();end if;
  elsif p.quiet_hours_start > p.quiet_hours_end and wall::time<p.quiet_hours_start and wall::time>=p.quiet_hours_end then return now();
  end if;
  until_date:=wall::date+case when wall::time>=p.quiet_hours_end then 1 else 0 end;
  return (until_date+p.quiet_hours_end) at time zone zone;
end $$;

create function notification_private.enqueue_apns() returns trigger language plpgsql security definer set search_path='' as $$
declare delivery uuid; prefs public.notification_preferences; allowed timestamptz;
begin
  if new.read_at is not null or new.seen_at is not null or new.priority>2 or
     (new.type<>'message' and new.event_type<>'security' and new.category not in ('appointments','applications','waitlist')) then return new;end if;
  select * into prefs from public.notification_preferences where user_id=new.user_id and push_enabled;
  if not found or not exists(select from notification_private.channel_configuration where channel='push' and enabled)
     or not exists(select from notification_private.apns_devices d join notification_private.channel_endpoints e on e.id=d.endpoint_id
       where e.user_id=new.user_id and e.revoked_at is null and d.refreshed_at>now()-interval '90 days') then return new;end if;
  if notification_private.apns_payload(new,'private') is null then return new;end if;
  allowed:=greatest(now()+interval '2 seconds',notification_private.apns_allowed_at(prefs));
  insert into notification_private.deliveries(notification_id,channel,status,available_at)
    values(new.id,'push','pending',allowed) on conflict(notification_id,channel) do nothing returning id into delivery;
  if delivery is null then return new;end if;
  insert into notification_private.apns_targets(delivery_id,endpoint_id,available_at)
    select delivery,e.id,allowed from notification_private.channel_endpoints e join notification_private.apns_devices d on d.endpoint_id=e.id
    where e.user_id=new.user_id and e.channel='push' and e.revoked_at is null and e.consented_at is not null and e.verified_at is not null
      and d.refreshed_at>now()-interval '90 days';
  return new;
end $$;
create trigger notifications_enqueue_apns after insert on public.notifications for each row execute function notification_private.enqueue_apns();

-- Check message access again on dispatch. Personal conversations and job messages have different participant rules.
create function notification_private.apns_payload(n public.notifications, preview text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_kind text; v_conversation uuid; v_message_id uuid; author uuid; content text; photo boolean; sender text; title text:='JobBridge'; body text;
begin
  if n.read_at is not null or n.seen_at is not null then return null;end if;
  if n.type='message' then
    begin v_message_id:=(n.data->>'message_id')::uuid;exception when invalid_text_representation then return null;end;
    if n.data ? 'direct_thread_id' then
      v_kind:='direct';
      select t.id,m.sender_id,m.content,m.has_photo into v_conversation,author,content,photo
        from public.chat_direct_messages m join public.chat_direct_threads t on t.id=m.thread_id
        where m.id=v_message_id and t.id::text=n.data->>'direct_thread_id' and n.user_id in(t.person_a,t.person_b)
          and m.sender_id<>n.user_id and m.sender_id in(t.person_a,t.person_b) and not(t.blocked_a or t.blocked_b) and m.deleted_at is null and m.read_at is null;
    else
      v_kind:='job';
      select a.id,m.sender_id,m.content,m.has_photo into v_conversation,author,content,photo
        from public.messages m join public.applications a on a.id=m.application_id join public.jobs j on j.id=a.job_id
        where m.id=v_message_id and a.id::text=n.data->>'application_id' and m.kind='chat' and m.sender_id<>n.user_id
          and n.user_id in(a.user_id,j.posted_by) and m.sender_id in(a.user_id,j.posted_by) and m.deleted_at is null and m.read_at is null
          and a.is_primary and a.conversation_state='open' and a.status in ('submitted','negotiating','accepted');
    end if;
    if v_conversation is null or exists(select from notification_private.chat_mutes m where m.owner_id=n.user_id and m.kind=v_kind and m.conversation=v_conversation)
      then return null;end if;
    body:='Du hast eine neue Nachricht.';
    if preview in ('sender','full') then
      select left(coalesce(nullif(trim(company_name),''),nullif(trim(full_name),''),'JobBridge'),80) into sender from public.profiles where id=author;
      title:=coalesce(sender,'JobBridge');
      if preview='full' then body:=left(case when photo and content='Foto' then 'Foto' else content end,160);end if;
    end if;
  else
    if n.data ? 'application_id' and not exists(select from public.applications a join public.jobs j on j.id=a.job_id
      where a.id::text=n.data->>'application_id' and n.user_id in(a.user_id,j.posted_by)) then return null;end if;
    body:=case when n.event_type='security' then 'Du hast einen neuen Hinweis zu deinem Konto.'
      when n.category='appointments' then 'Es gibt Neuigkeiten zu einem Termin.'
      when n.category in ('applications','waitlist') then 'Es gibt Neuigkeiten zu einem Auftrag.' end;
    if body is null then return null;end if;
  end if;
  return jsonb_strip_nulls(jsonb_build_object('aps',jsonb_build_object('alert',jsonb_build_object('title',title,'body',body),
    'sound','default','thread-id',v_conversation),'recipient',n.user_id,'notification_id',n.id,
    'conversation_id',v_conversation,'conversation_kind',v_kind,'message_id',v_message_id));
end $$;

create function notification_private.apns_update_delivery(p_delivery uuid) returns void language plpgsql security definer set search_path='' as $$
declare complete boolean; sent boolean; failed boolean;
begin
  perform from notification_private.deliveries where id=p_delivery and status in('pending','processing') for update;
  if not found then return;end if;
  select not coalesce(bool_or(status in('ready','leased','dispatching')),false),
    coalesce(bool_or(status='sent'),false),coalesce(bool_or(status in('failed','unknown')),false)
    into complete,sent,failed from notification_private.apns_targets where delivery_id=p_delivery;
  if complete then
    update notification_private.deliveries set status=case when sent then 'sent' when failed then 'failed' else 'cancelled' end,
      delivered_at=case when sent then now() end,updated_at=now() where id=p_delivery;
  end if;
end $$;

-- Removing an installation cascades its individual work. Reconcile the existing delivery for the other devices.
create function notification_private.apns_endpoint_removed() returns trigger language plpgsql security definer set search_path='' as $$
begin perform notification_private.apns_update_delivery(old.delivery_id); return old;end $$;
create trigger apns_endpoint_removed after delete on notification_private.apns_targets for each row execute function notification_private.apns_endpoint_removed();

create function public.chat_push_claim(p_environments text[]) returns table(target_id uuid,lease_id uuid)
language plpgsql security definer set search_path='' as $$
declare stale uuid;
begin
  if coalesce(cardinality(p_environments),0) not between 1 and 2 or array_position(p_environments,null) is not null
    or not p_environments <@ array['sandbox','production']::text[] then raise exception 'Invalid APNs environments';end if;
  insert into notification_private.apns_worker_heartbeat(environment,last_seen)
    select distinct env,now() from unnest(p_environments) env
    on conflict(environment) do update set last_seen=excluded.last_seen where apns_worker_heartbeat.last_seen<now()-interval '30 seconds';
  -- A lost network response may already have reached Apple. Never redispatch an ambiguous send.
  for stale in
    with expired as (select id from notification_private.apns_targets where status='dispatching' and available_at<=now()
      order by available_at,id limit 32 for update skip locked)
    update notification_private.apns_targets t set status='unknown',lease=null from expired where t.id=expired.id returning t.delivery_id
  loop perform notification_private.apns_update_delivery(stale);end loop;
  return query
    with work as (
      select t.id from notification_private.apns_targets t join notification_private.apns_devices i on i.endpoint_id=t.endpoint_id
      where t.status in('ready','leased') and t.available_at<=now() and i.environment=any(p_environments)
      order by t.available_at,t.id limit 8 for update of t skip locked
    ) update notification_private.apns_targets t set status='leased',lease=gen_random_uuid(),available_at=now()+interval '60 seconds'
      from work where t.id=work.id returning t.id,t.lease;
end $$;

create function public.chat_push_target(p_target uuid,p_lease uuid) returns table(token text,environment text,payload jsonb)
language plpgsql security definer set search_path='' as $$
declare target notification_private.apns_targets; details record; content jsonb; due timestamptz;
begin
  select * into target from notification_private.apns_targets where id=p_target and lease=p_lease and status='leased' and available_at>now() for update;
  if not found then return;end if;
  select n notice,p prefs,i.token,i.environment into details
    from notification_private.deliveries d join public.notifications n on n.id=d.notification_id
    join notification_private.channel_configuration c on c.channel=d.channel and c.enabled
    join public.notification_preferences p on p.user_id=n.user_id and p.push_enabled
    join notification_private.channel_endpoints e on e.id=target.endpoint_id and e.user_id=n.user_id and e.channel='push'
    join notification_private.apns_devices i on i.endpoint_id=e.id and i.refreshed_at>now()-interval '90 days'
    where d.id=target.delivery_id and d.channel='push' and d.status in('pending','processing')
      and n.inserted_at>now()-interval '24 hours' and e.verified_at is not null and e.consented_at is not null and e.revoked_at is null;
  if found then content:=notification_private.apns_payload(details.notice,(details.prefs).push_preview);end if;
  if content is null then
    update notification_private.apns_targets set status='skipped',lease=null where id=target.id;
    perform notification_private.apns_update_delivery(target.delivery_id);
    return;
  end if;
  due:=notification_private.apns_allowed_at(details.prefs);
  if due>now() then
    update notification_private.apns_targets set status='ready',lease=null,available_at=due where id=target.id;return;
  end if;
  update notification_private.apns_targets set status='dispatching',attempts=attempts+1,available_at=now()+interval '30 seconds' where id=target.id;
  return query select details.token,details.environment,content;
end $$;

create function public.chat_push_finish(p_target uuid,p_lease uuid,p_outcome text,p_expired_digest text default null,p_invalidated_at timestamptz default null)
returns void language plpgsql security definer set search_path='' as $$
declare t notification_private.apns_targets;
begin
  if p_outcome is null or p_outcome not in ('sent','expired','retry','failed','unknown') then raise exception 'Invalid outcome';end if;
  select * into t from notification_private.apns_targets where id=p_target and status='dispatching' and lease=p_lease for update;
  if not found then return;end if;
  if p_outcome='expired' and p_expired_digest is not null and p_invalidated_at is not null then
    update notification_private.channel_endpoints e set revoked_at=now() from notification_private.apns_devices i
      where e.id=t.endpoint_id and i.endpoint_id=e.id and e.verified_at<=least(t.available_at-interval '30 seconds',p_invalidated_at)
        and encode(sha256(convert_to(i.token,'UTF8')),'hex')=p_expired_digest;
  end if;
  update notification_private.apns_targets set status=case when p_outcome='retry' and t.attempts<5 then 'ready'
      when p_outcome in('expired','retry') then 'failed' else p_outcome end,
    lease=null,available_at=now()+interval '15 seconds'*(t.attempts*t.attempts) where id=t.id;
  perform notification_private.apns_update_delivery(t.delivery_id);
end $$;

revoke all on function notification_private.direct_message_notice(),notification_private.apns_allowed_at(public.notification_preferences),
  notification_private.enqueue_apns(),notification_private.apns_payload(public.notifications,text),notification_private.apns_update_delivery(uuid),
  notification_private.apns_endpoint_removed() from public,anon,authenticated,service_role;
revoke all on function public.chat_push_register(uuid,text,text,uuid,text),public.chat_push_unregister(uuid,uuid),
  public.chat_push_preferences(),public.chat_push_set_preferences(boolean,uuid),public.chat_push_set_preview(text,uuid),
  public.chat_push_thread_muted(uuid,text),public.chat_push_set_thread_muted(uuid,text,boolean,uuid) from public,anon,authenticated,service_role;
grant execute on function public.chat_push_register(uuid,text,text,uuid,text),public.chat_push_unregister(uuid,uuid),
  public.chat_push_preferences(),public.chat_push_set_preferences(boolean,uuid),public.chat_push_set_preview(text,uuid),
  public.chat_push_thread_muted(uuid,text),public.chat_push_set_thread_muted(uuid,text,boolean,uuid) to authenticated;
revoke all on function public.chat_push_claim(text[]),public.chat_push_target(uuid,uuid),public.chat_push_finish(uuid,uuid,text,text,timestamptz)
  from public,anon,authenticated,service_role;
grant execute on function public.chat_push_claim(text[]),public.chat_push_target(uuid,uuid),public.chat_push_finish(uuid,uuid,text,text,timestamptz) to service_role;
update notification_private.channel_configuration set enabled=true where channel='push';
