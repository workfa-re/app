-- Only compact photo metadata travels with the message feed. Photo bytes are read on demand.
alter table public.messages add column has_photo boolean not null default false;
create table public.chat_photo_files (
  message_id uuid primary key references public.messages(id) on delete cascade,
  jpeg bytea not null check (octet_length(jpeg) between 4 and 393216)
);
create table public.chat_saved_contacts (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  contact_id uuid not null references public.profiles(id) on delete cascade,
  primary key (owner_id,contact_id), check (owner_id <> contact_id)
);
create index chat_saved_contacts_contact on public.chat_saved_contacts(contact_id);

create table public.chat_app_devices (
  device_id uuid primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  seen_at timestamptz not null default now(), available boolean not null
);
create index chat_app_devices_user on public.chat_app_devices(user_id, seen_at desc);

create table public.chat_audio_calls (
  id uuid primary key, application_id uuid not null references public.applications(id) on delete cascade,
  caller uuid not null references public.profiles(id) on delete cascade,
  callee uuid not null references public.profiles(id) on delete cascade,
  caller_device uuid not null, callee_device uuid,
  status text not null check (status in ('ringing','active','ended')),
  created_at timestamptz not null default now(),
  caller_seen timestamptz not null default now(), callee_seen timestamptz,
  check (caller <> callee)
);
create index chat_audio_calls_caller on public.chat_audio_calls(caller,created_at desc);
create index chat_audio_calls_callee on public.chat_audio_calls(callee,created_at desc);
create index chat_audio_calls_application on public.chat_audio_calls(application_id);

alter table public.chat_photo_files enable row level security;
alter table public.chat_saved_contacts enable row level security;
alter table public.chat_app_devices enable row level security;
alter table public.chat_audio_calls enable row level security;
revoke all on public.chat_photo_files,public.chat_saved_contacts,public.chat_app_devices,public.chat_audio_calls from public,anon,authenticated;

create function public.chat_send_photo(p_application_id uuid,p_client_nonce uuid,p_jpeg text,p_caption text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid(); bytes bytea; receipt jsonb; msg public.messages; previous bytea; caption text:=btrim(coalesce(p_caption,'')); marker text;
begin
  if actor is null or p_client_nonce is null or p_jpeg is null or length(p_jpeg) not between 8 and 524288
     or not public.is_application_participant(p_application_id,actor) then raise exception 'Foto nicht verfügbar.'; end if;
  if char_length(caption)>1198 then raise exception 'Die Bildunterschrift ist zu lang.'; end if;
  marker:=case when caption='' then 'Foto' else '📷 ' || caption end;
  bytes := decode(p_jpeg,'base64');
  if octet_length(bytes) not between 4 and 393216 or substring(bytes from 1 for 3) <> decode('ffd8ff','hex')
     or substring(bytes from octet_length(bytes)-1 for 2) <> decode('ffd9','hex') then raise exception 'Ungültiges JPEG-Foto.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text,84218));
  select * into msg from public.messages where sender_id=actor and client_nonce=p_client_nonce;
  if found then
    select f.jpeg into previous from public.chat_photo_files f where f.message_id=msg.id;
    if msg.application_id<>p_application_id or not msg.has_photo or msg.deleted_at is not null or previous is distinct from bytes or msg.content<>marker then
      raise exception 'Die Nachricht wurde bereits verarbeitet.';
    end if;
  else
    if (select count(*) from public.messages where sender_id=actor and has_photo and created_at > now()-interval '1 day') >= 100 then
      raise exception 'Das Tageslimit für Fotos ist erreicht.';
    end if;
    receipt := public.send_application_message(p_application_id,marker,p_client_nonce);
    if not coalesce((receipt->>'ok')::boolean,false) then return receipt; end if;
    if receipt->>'unchanged'='true' then raise exception 'Diese Nachricht existiert schon.'; end if;
    update public.messages set has_photo=true where id=(receipt->'message'->>'id')::uuid returning * into strict msg;
    insert into public.chat_photo_files values(msg.id,bytes);
  end if;
  return jsonb_build_object('ok',true,'message',to_jsonb(msg));
end $$;
create index messages_recent_photos on public.messages(sender_id,created_at) where has_photo;

create function public.chat_read_photo(p_message_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select replace(encode(f.jpeg,'base64'), E'\n','') from public.chat_photo_files f
  join public.messages m on m.id=f.message_id where m.id=p_message_id and m.deleted_at is null
  and public.is_application_participant(m.application_id,auth.uid());
$$;
create function public.chat_delete_own_message(p_message_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare msg public.messages;
begin
  select * into msg from public.messages where id=p_message_id and sender_id=auth.uid() and kind in ('application','chat')
     and public.is_application_participant(application_id,auth.uid()) for update;
  if not found then raise exception 'Diese Nachricht kann nicht gelöscht werden.'; end if;
  if msg.deleted_at is null then
    delete from public.chat_photo_files where message_id=msg.id;
    update public.messages set content='Nachricht gelöscht',deleted_at=now() where id=msg.id returning * into msg;
    if msg.kind='application' then update public.applications set message='Nachricht gelöscht' where id=msg.application_id and user_id=auth.uid(); end if;
  end if;
  return jsonb_build_object('ok',true,'message',to_jsonb(msg));
end $$;

create function public.chat_partner(p_application_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select case when a.user_id=auth.uid() then j.posted_by else a.user_id end from public.applications a
  join public.jobs j on j.id=a.job_id where a.id=p_application_id and auth.uid() in (a.user_id,j.posted_by);
$$;
create function public.chat_save_contact(p_application_id uuid,p_save boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare partner uuid:=public.chat_partner(p_application_id);
begin
  if partner is null then raise exception 'Kontakt nicht verfügbar.'; end if;
  if p_save then insert into public.chat_saved_contacts values(auth.uid(),partner) on conflict do nothing;
  else delete from public.chat_saved_contacts where owner_id=auth.uid() and contact_id=partner; end if;
end $$;
create function public.chat_contacts() returns table(profile_id uuid, full_name text,company_name text,avatar_url text,
    application_id uuid,can_write boolean) language sql stable security definer set search_path = '' as $$
  select c.contact_id,p.full_name,p.company_name,p.avatar_url,h.id,coalesce(h.writable,false)
    from public.chat_saved_contacts c join public.profiles p on p.id=c.contact_id
    left join lateral (select a.id,(a.is_primary and a.conversation_state='open' and a.status in ('submitted','negotiating','accepted')) writable
      from public.applications a join public.jobs j on j.id=a.job_id
      where (a.user_id=c.owner_id and j.posted_by=c.contact_id) or (a.user_id=c.contact_id and j.posted_by=c.owner_id)
      order by writable desc,a.last_activity_at desc nulls last,a.id limit 1) h on true
    where c.owner_id=auth.uid() order by coalesce(nullif(p.company_name,''),p.full_name),c.contact_id;
$$;

-- Device presence is only disclosed to an existing conversation partner.
create function public.chat_app_presence(p_device uuid,p_available boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_device is null then raise exception 'Anmeldung erforderlich.'; end if;
  insert into public.chat_app_devices(device_id,user_id,available) values(p_device,auth.uid(),p_available)
    on conflict(device_id) do update set user_id=excluded.user_id,seen_at=now(),available=excluded.available;
end $$;
create function public.chat_call_availability(p_application_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when bool_or(d.available and d.seen_at>now()-interval '45 seconds') then 'available'
    when count(d.device_id)>0 then 'offline' else 'unknown' end
  from public.chat_app_devices d where d.user_id=public.chat_partner(p_application_id);
$$;
create function public.chat_call_live(c public.chat_audio_calls) returns boolean language sql stable set search_path = '' as $$
  select (c.status='ringing' and c.created_at>now()-interval '40 seconds')
      or (c.status='active' and least(c.caller_seen,c.callee_seen)>now()-interval '45 seconds');
$$;
create function public.chat_call_writable(p_application_id uuid) returns boolean language sql stable set search_path = '' as $$
  select exists(select 1 from public.applications where id=p_application_id and is_primary and conversation_state='open'
                and status in ('submitted','negotiating','accepted'));
$$;
create function public.chat_start_call(p_application_id uuid,p_device uuid,p_call uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare actor uuid:=auth.uid(); partner uuid:=public.chat_partner(p_application_id); previous public.chat_audio_calls;
begin
  if partner is null or partner=actor or p_device is null or p_call is null then raise exception 'Anruf nicht möglich.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(least(actor,partner)::text,84219));
  perform pg_advisory_xact_lock(hashtextextended(greatest(actor,partner)::text,84219));
  select * into previous from public.chat_audio_calls where id=p_call;
  if found then
    if previous.caller=actor and previous.application_id=p_application_id and previous.caller_device=p_device
      and public.chat_call_live(previous) then return previous.id; end if;
    raise exception 'Dieser Anruf ist beendet.';
  end if;
  if not public.chat_call_writable(p_application_id) or public.chat_call_availability(p_application_id)<>'available' then
    raise exception 'Die andere Person ist gerade nicht in JobBridge erreichbar.'; end if;
  if exists(select 1 from public.chat_audio_calls c where (c.caller in (actor,partner) or c.callee in (actor,partner))
            and public.chat_call_live(c)) then raise exception 'Es läuft bereits ein Anruf.'; end if;
  insert into public.chat_audio_calls(id,application_id,caller,callee,caller_device,status)
    values(p_call,p_application_id,actor,partner,p_device,'ringing'); return p_call;
end $$;
create function public.chat_call_update(p_call uuid,p_device uuid,p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.chat_audio_calls; actor uuid:=auth.uid();
begin
  select * into c from public.chat_audio_calls where id=p_call and actor in (caller,callee) for update;
  if not found or p_device is null or (c.caller=actor and c.caller_device<>p_device)
    or (c.callee=actor and c.callee_device is not null and c.callee_device<>p_device) then raise exception 'Anruf nicht verfügbar.'; end if;
  if p_action='end' then update public.chat_audio_calls set status='ended' where id=c.id; return; end if;
  if not public.chat_call_live(c) or not public.chat_call_writable(c.application_id) then raise exception 'Dieser Anruf ist beendet.'; end if;
  if p_action='accept' and c.callee=actor and c.status='ringing' then
    update public.chat_audio_calls set callee_device=p_device,status='active',callee_seen=now(),caller_seen=now() where id=c.id;
  elsif p_action='keep' and c.status='active' then
    update public.chat_audio_calls set caller_seen=case when caller=actor then now() else caller_seen end,
      callee_seen=case when callee=actor then now() else callee_seen end where id=c.id;
  else raise exception 'Anruf nicht verfügbar.'; end if;
end $$;
create function public.chat_current_call(p_device uuid) returns table(id uuid,application_id uuid,incoming boolean,status text,partner_name text)
language sql stable security definer set search_path = '' as $$
 select c.id,c.application_id,c.callee=auth.uid(),c.status,coalesce(nullif(p.company_name,''),nullif(p.full_name,''),'Kontakt')
 from public.chat_audio_calls c join public.profiles p on p.id=case when c.caller=auth.uid() then c.callee else c.caller end
 where ((c.caller=auth.uid() and c.caller_device=p_device) or (c.callee=auth.uid() and (c.callee_device is null or c.callee_device=p_device)))
 and public.chat_call_live(c) and public.chat_call_writable(c.application_id) order by c.created_at desc limit 1;
$$;
-- Wake foreground clients on a per-user private topic. Heartbeats never generate notifications.
create function public.chat_call_notify() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='INSERT' or new.status is distinct from old.status then
    perform realtime.send('{}'::jsonb,'call','jobbridge-ring:'||new.callee::text,true);
    perform realtime.send('{}'::jsonb,'call','jobbridge-ring:'||new.caller::text,true);
  end if;
  return new;
end $$;
create trigger chat_call_signal after insert or update of status on public.chat_audio_calls
  for each row execute function public.chat_call_notify();
revoke all on function public.chat_call_notify() from public,anon,authenticated;
create policy chat_call_ring_receive on realtime.messages for select to authenticated
  using (extension='broadcast' and (select realtime.topic())='jobbridge-ring:'||(select auth.uid())::text);

-- Use a distinct private topic for each call. There is no audio history in the database.
create function public.chat_audio_channel_allowed(p_topic text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.chat_audio_calls c where c.id=case when p_topic ~ '^jobbridge-call:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then substring(p_topic from 16)::uuid end
    and auth.uid() in (c.caller,c.callee) and c.status='active' and public.chat_call_live(c) and public.chat_call_writable(c.application_id));
$$;
create policy chat_audio_receive on realtime.messages for select to authenticated
  using (extension='broadcast' and public.chat_audio_channel_allowed((select realtime.topic())));
create policy chat_audio_send on realtime.messages for insert to authenticated
  with check (extension='broadcast' and public.chat_audio_channel_allowed((select realtime.topic())));

do $$
declare signature regprocedure;
begin
  foreach signature in array array['public.chat_send_photo(uuid,uuid,text,text)'::regprocedure,'public.chat_read_photo(uuid)',
   'public.chat_delete_own_message(uuid)','public.chat_save_contact(uuid,boolean)','public.chat_contacts()',
   'public.chat_app_presence(uuid,boolean)','public.chat_call_availability(uuid)','public.chat_start_call(uuid,uuid,uuid)',
   'public.chat_call_update(uuid,uuid,text)','public.chat_current_call(uuid)','public.chat_audio_channel_allowed(text)']
  loop
    execute format('revoke all on function %s from public,anon',signature);
    execute format('grant execute on function %s to authenticated',signature);
  end loop;
end $$;
revoke all on function public.chat_partner(uuid),public.chat_call_writable(uuid),public.chat_call_live(public.chat_audio_calls) from public,anon,authenticated;
