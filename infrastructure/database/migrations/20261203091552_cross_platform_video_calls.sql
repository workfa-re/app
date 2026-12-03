-- Share the existing call lock, participant lookup, expiry and private ringing notifications.
alter table public.chat_audio_calls add column rtc_kind text check (rtc_kind in ('audio','video')),
  add column ios_receiver_only boolean not null default false;
create schema if not exists chat_media_private;
revoke all on schema chat_media_private from public, anon, authenticated;
create table chat_media_private.devices (
  owner_id uuid not null references public.profiles(id) on delete cascade, device uuid not null,
  platform text not null check (platform in ('ios','web')), ready boolean not null, seen_at timestamptz not null,
  primary key (owner_id,device)
);
create table chat_media_private.descriptions (
  call_id uuid primary key references public.chat_audio_calls(id) on delete cascade,
  offer text, answer text, expires_at timestamptz not null default now()+interval '2 minutes'
);
alter table chat_media_private.devices enable row level security;
alter table chat_media_private.descriptions enable row level security;
revoke all on chat_media_private.devices, chat_media_private.descriptions from public, anon, authenticated;
create index rtc_descriptions_expiry on chat_media_private.descriptions(expires_at);

create function public.chat_rtc_presence(p_device uuid,p_platform text,p_available boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or p_device is null or p_platform not in ('ios','web') then raise exception 'Gerät nicht verfügbar.'; end if;
  delete from chat_media_private.descriptions where expires_at<now();
  insert into chat_media_private.devices values(auth.uid(),p_device,p_platform,p_available,now())
  on conflict(owner_id,device) do update set ready=excluded.ready,seen_at=excluded.seen_at, platform=excluded.platform;
end $$;

create function public.chat_rtc_availability(p_application_id uuid,p_app_only boolean) returns text
language sql stable security definer set search_path='' as $$
  select case when bool_or(d.ready and d.seen_at>now()-interval '45 seconds') then 'available'
    when count(*)>0 then 'offline' else 'unknown' end
  from chat_media_private.devices d where d.owner_id=public.chat_partner(p_application_id)
    and (not p_app_only or d.platform='ios') and public.chat_call_writable(p_application_id);
$$;

create function public.chat_rtc_start(p_application_id uuid,p_device uuid,p_call uuid,p_kind text) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); partner uuid:=public.chat_partner(p_application_id); direct_id uuid;
  platform_name text; existing public.chat_audio_calls;
begin
  if actor is null or partner is null or partner=actor or p_call is null or p_kind is null or p_kind not in ('audio','video')
    or not public.chat_call_writable(p_application_id) then raise exception 'Anruf nicht verfügbar.'; end if;
  select platform into platform_name from chat_media_private.devices where owner_id=actor and device=p_device and ready and seen_at>now()-interval '45 seconds';
  if platform_name is null then raise exception 'Gerät nicht verfügbar.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(least(actor,partner)::text,84219));
  perform pg_advisory_xact_lock(hashtextextended(greatest(actor,partner)::text,84219));
  select * into existing from public.chat_audio_calls where id=p_call;
  if found then
    if existing.caller=actor and existing.caller_device=p_device and existing.rtc_kind=p_kind
      and coalesce(existing.application_id,existing.direct_thread_id)=p_application_id and public.chat_call_live(existing) then return existing.id; end if;
    raise exception 'Anruf nicht verfügbar.';
  end if;
  if public.chat_rtc_availability(p_application_id,platform_name='ios')<>'available' then raise exception 'Kontakt gerade nicht erreichbar.'; end if;
  if exists(select from public.chat_audio_calls c where (c.caller in (actor,partner) or c.callee in (actor,partner)) and public.chat_call_live(c)) then
    raise exception 'Es läuft bereits ein Anruf.'; end if;
  select id into direct_id from public.chat_direct_threads where id=p_application_id and actor in (person_a,person_b);
  delete from chat_media_private.descriptions where expires_at<now();
  insert into public.chat_audio_calls(id,application_id,direct_thread_id,caller,callee,caller_device,status,rtc_kind,ios_receiver_only)
    values(p_call,case when direct_id is null then p_application_id end,direct_id,actor,partner,p_device,'ringing',p_kind,platform_name='ios');
  return p_call;
end $$;

create function chat_media_private.owns_device(c public.chat_audio_calls,d uuid) returns boolean language sql stable set search_path='' as $$
  select (c.caller=auth.uid() and c.caller_device=d) or (c.callee=auth.uid()
    and (c.callee_device=d or (c.callee_device is null and exists(select from chat_media_private.devices
      where owner_id=auth.uid() and device=d and ready and seen_at>now()-interval '45 seconds' and (not c.ios_receiver_only or platform='ios')))));
$$;

create function public.chat_rtc_current(p_device uuid) returns table(id uuid,application_id uuid,incoming boolean,status text,partner_name text,
  kind text,remote_sdp text)
language sql stable security definer set search_path='' as $$
  select c.id,coalesce(c.application_id,c.direct_thread_id),c.callee=auth.uid(),c.status,
    coalesce(nullif(p.company_name,''),nullif(p.full_name,''),'Kontakt'),c.rtc_kind,
    case when c.status='active' and s.expires_at>now() then case when c.caller=auth.uid() then s.answer else s.offer end end
  from public.chat_audio_calls c join public.profiles p on p.id=case when c.caller=auth.uid() then c.callee else c.caller end
  left join chat_media_private.descriptions s on s.call_id=c.id
  where auth.uid() in (c.caller,c.callee) and c.rtc_kind is not null and chat_media_private.owns_device(c,p_device)
    and public.chat_call_live(c) and public.chat_call_writable(coalesce(c.application_id,c.direct_thread_id)) order by c.created_at desc limit 1;
$$;

create function public.chat_rtc_update(p_call uuid,p_device uuid,p_action text,p_sdp text default null) returns void
language plpgsql security definer set search_path='' as $$
declare c public.chat_audio_calls; actor uuid:=auth.uid();
begin
  select * into c from public.chat_audio_calls where id=p_call and rtc_kind is not null and actor in(caller,callee) for update;
  if not found or chat_media_private.owns_device(c,p_device) is not true then raise exception 'Anruf nicht verfügbar.'; end if;
  if p_action='end' then
    update public.chat_audio_calls set status='ended' where id=c.id;
    delete from chat_media_private.descriptions where call_id=c.id; return;
  end if;
  if not public.chat_call_live(c) or not public.chat_call_writable(coalesce(c.application_id,c.direct_thread_id)) then raise exception 'Dieser Anruf ist beendet.'; end if;
  if p_action='accept' and c.callee=actor and c.status='ringing' then
    update public.chat_audio_calls set callee_device=p_device,status='active',caller_seen=now(),callee_seen=now() where id=c.id;
  elsif p_action='keep' and c.status='active' then
    update public.chat_audio_calls set caller_seen=case when caller=actor then now() else caller_seen end,
      callee_seen=case when callee=actor then now() else callee_seen end where id=c.id;
  elsif p_action in ('offer','answer') and c.status='active' and c.created_at > now()-interval '3 minutes'
      and p_sdp like 'v=0%' and octet_length(p_sdp) between 32 and 98304 then
    if p_action='offer' and actor=c.caller then
      insert into chat_media_private.descriptions(call_id,offer) values(c.id,p_sdp)
        on conflict(call_id) do update set offer=excluded.offer where chat_media_private.descriptions.offer=excluded.offer;
    elsif p_action='answer' and c.callee=actor then
      update chat_media_private.descriptions set answer=p_sdp where call_id=c.id and offer is not null and (answer is null or answer=p_sdp);
    else raise exception 'Ungültiges Signal.'; end if;
    if not found then raise exception 'Ungültiges Signal.'; end if;
  else raise exception 'Anruf nicht verfügbar.'; end if;
end $$;

-- Coturn REST credentials are issued only to the two devices in an accepted call.
create function public.chat_rtc_ice(p_call uuid,p_device uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare shared_key text; relay_urls text; username text; result jsonb:='[{"urls":["stun:stun.l.google.com:19302"]}]';
begin
  if not exists(select from public.chat_audio_calls c where c.id=p_call and auth.uid() in (c.caller,c.callee) and c.status='active'
    and c.rtc_kind is not null and chat_media_private.owns_device(c,p_device) and public.chat_call_live(c)
    and public.chat_call_writable(coalesce(c.application_id,c.direct_thread_id))) then raise exception 'Anruf nicht verfügbar.'; end if;
  if to_regclass('vault.decrypted_secrets') is not null then
    execute 'select max(decrypted_secret) filter (where name=''jobbridge_rtc_turn_secret''), max(decrypted_secret) filter (where name=''jobbridge_rtc_turn_urls'') from vault.decrypted_secrets where name in (''jobbridge_rtc_turn_secret'',''jobbridge_rtc_turn_urls'')'
      into shared_key, relay_urls;
  end if;
  if nullif(shared_key,'') is not null and nullif(relay_urls,'') is not null then
    username:=floor(extract(epoch from now()+interval '12 hours'))::bigint::text||':'||auth.uid()::text;
    result:=result||jsonb_build_array(jsonb_build_object('urls',regexp_split_to_array(trim(relay_urls),'\s*,\s*'),'username',username,
      'credential',encode(extensions.hmac(username,shared_key,'sha1'),'base64')));
  end if;
  return result;
end $$;

-- Older PCM clients must never receive or answer a WebRTC call.
alter function public.chat_current_call(uuid) rename to chat_legacy_current_call;
alter function public.chat_call_update(uuid,uuid,text) rename to chat_legacy_call_update;
revoke all on function public.chat_legacy_current_call(uuid), public.chat_legacy_call_update(uuid,uuid,text) from public, anon, authenticated;
create function public.chat_current_call(p_device uuid) returns table(id uuid,application_id uuid,incoming boolean,status text,partner_name text)
language sql stable security definer set search_path='' as $$
  select l.* from public.chat_legacy_current_call(p_device) l join public.chat_audio_calls c on c.id=l.id where c.rtc_kind is null;
$$;
create function public.chat_call_update(p_call uuid,p_device uuid,p_action text) returns void language plpgsql security definer set search_path='' as $$
begin
  if exists(select from public.chat_audio_calls where id=p_call and rtc_kind is null) then
    perform public.chat_legacy_call_update(p_call,p_device,p_action);
  else raise exception 'Anruf nicht verfügbar.'; end if;
end $$;
do $$ declare sig regprocedure; begin
  foreach sig in array array['public.chat_rtc_presence(uuid,text,boolean)'::regprocedure,'public.chat_rtc_availability(uuid,boolean)',
    'public.chat_rtc_start(uuid,uuid,uuid,text)','public.chat_rtc_current(uuid)','public.chat_rtc_update(uuid,uuid,text,text)',
    'public.chat_rtc_ice(uuid,uuid)','public.chat_current_call(uuid)','public.chat_call_update(uuid,uuid,text)'] loop
    execute format('revoke all on function %s from public,anon',sig);
    execute format('grant execute on function %s to authenticated',sig);
  end loop;
end $$;
