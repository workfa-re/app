-- A personal conversation belongs to a pair of existing contacts, independently of any application.
create table public.chat_direct_threads (
  id uuid primary key default gen_random_uuid(),
  person_a uuid not null references public.profiles(id) on delete cascade,
  person_b uuid not null references public.profiles(id) on delete cascade,
  blocked_a boolean not null default false, blocked_b boolean not null default false,
  unique(person_a,person_b), check (person_a < person_b)
);
create index chat_direct_threads_b on public.chat_direct_threads(person_b);
create table public.chat_direct_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.chat_direct_threads(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  client_nonce uuid not null, content text not null check (char_length(content) between 1 and 1200),
  kind text not null default 'chat' check (kind='chat'), has_photo boolean not null default false,
  created_at timestamptz not null default clock_timestamp(), read_at timestamptz, deleted_at timestamptz,
  unique(sender_id,client_nonce)
);
create index chat_direct_message_order on public.chat_direct_messages(thread_id,created_at desc,id desc);
create index chat_direct_unread on public.chat_direct_messages(thread_id,sender_id) where read_at is null and deleted_at is null;
create index chat_direct_recent_photos on public.chat_direct_messages(sender_id,created_at) where has_photo;
create table public.chat_direct_photos (
  message_id uuid primary key references public.chat_direct_messages(id) on delete cascade,
  jpeg bytea not null check(octet_length(jpeg) between 4 and 393216)
);
alter table public.chat_direct_threads enable row level security;
alter table public.chat_direct_messages enable row level security;
alter table public.chat_direct_photos enable row level security;
revoke all on public.chat_direct_threads,public.chat_direct_messages,public.chat_direct_photos from public,anon,authenticated;
grant select on public.chat_direct_threads,public.chat_direct_messages to authenticated;
create policy direct_participants on public.chat_direct_threads for select to authenticated
  using ((select auth.uid()) in (person_a,person_b));
create policy direct_message_participants on public.chat_direct_messages for select to authenticated
  using (exists(select 1 from public.chat_direct_threads t where t.id=thread_id));

create function public.chat_open_direct(p_contact uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); thread uuid;
begin
  if actor is null or not exists(select 1 from public.chat_saved_contacts where owner_id=actor and contact_id=p_contact)
    then raise exception 'Speichere diesen Kontakt zuerst.'; end if;
  insert into public.chat_direct_threads(person_a,person_b) values(least(actor,p_contact),greatest(actor,p_contact))
    on conflict (person_a,person_b) do nothing;
  select id into strict thread from public.chat_direct_threads where person_a=least(actor,p_contact) and person_b=greatest(actor,p_contact);
  return thread;
end $$;

create function public.chat_direct_access(p_thread uuid) returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('can_write',not (blocked_a or blocked_b),'i_block',case when person_a=auth.uid() then blocked_a else blocked_b end)
    from public.chat_direct_threads where id=p_thread;
$$;
create function public.chat_direct_block(p_thread uuid,p_block boolean) returns void language plpgsql security definer set search_path='' as $$
begin
  update public.chat_direct_threads set
    blocked_a=case when person_a=auth.uid() then p_block else blocked_a end,
    blocked_b=case when person_b=auth.uid() then p_block else blocked_b end
    where id=p_thread and auth.uid() in (person_a,person_b);
  if not found then raise exception 'Kontakt nicht verfügbar.'; end if;
  if p_block then
    update public.chat_audio_calls set status='ended' where direct_thread_id=p_thread and status in ('ringing','active');
  end if;
end $$;

create or replace function public.chat_partner(p_application_id uuid) returns uuid language sql stable security definer set search_path='' as $$
  select case when t.person_a=auth.uid() then t.person_b else t.person_a end
    from public.chat_direct_threads t where t.id=p_application_id and auth.uid() in (t.person_a,t.person_b)
  union all
  select case when a.user_id=auth.uid() then j.posted_by else a.user_id end from public.applications a
    join public.jobs j on j.id=a.job_id where a.id=p_application_id and auth.uid() in (a.user_id,j.posted_by)
  limit 1;
$$;
create function public.chat_direct_profile(p_thread uuid) returns table(profile_id uuid,full_name text,company_name text,account_type text,
  avatar_url text,bio text,city text,country text,skills text,interests text)
language sql stable security definer set search_path='' as $$
  select p.id,p.full_name,p.company_name,p.account_type::text,p.avatar_url,p.bio,p.city,p.country,p.skills,p.interests
    from public.chat_direct_threads t join public.profiles p on p.id=case when t.person_a=auth.uid() then t.person_b else t.person_a end
    where t.id=p_thread and auth.uid() in (t.person_a,t.person_b);
$$;
create function public.chat_direct_inbox() returns table(thread_id uuid,profile_id uuid,full_name text,company_name text,avatar_url text,
  preview text,last_activity timestamptz,unread integer,can_write boolean) language sql stable security definer set search_path='' as $$
  select t.id,p.id,p.full_name,p.company_name,p.avatar_url,m.content,m.created_at,
    (select count(*)::integer from public.chat_direct_messages u where u.thread_id=t.id and u.sender_id=p.id and u.read_at is null and u.deleted_at is null),
    not (t.blocked_a or t.blocked_b)
  from public.chat_direct_threads t join public.profiles p on p.id=case when t.person_a=auth.uid() then t.person_b else t.person_a end
  cross join lateral (select msg.content,msg.created_at from public.chat_direct_messages msg where msg.thread_id=t.id order by msg.created_at desc,msg.id desc limit 1) m
  where auth.uid() in (t.person_a,t.person_b) order by m.created_at desc,t.id;
$$;
create function public.chat_direct_send(p_thread uuid,p_client_nonce uuid,p_content text,p_jpeg text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); t public.chat_direct_threads; m public.chat_direct_messages; body text:=btrim(coalesce(p_content,'')); bytes bytea;
begin
  if actor is null or p_client_nonce is null then raise exception 'Anmeldung erforderlich.'; end if;
  select * into t from public.chat_direct_threads where id=p_thread and actor in (person_a,person_b) for update;
  if not found then raise exception 'Chat nicht verfügbar.'; end if;
  if p_jpeg is null then
    if char_length(body) not between 1 and 1200 then raise exception 'Die Nachricht muss zwischen 1 und 1.200 Zeichen enthalten.'; end if;
  else
    if char_length(body)>1198 or length(p_jpeg) not between 8 and 524288 then raise exception 'Dieses Foto ist zu groß.'; end if;
    bytes:=decode(p_jpeg,'base64');
    if octet_length(bytes) not between 4 and 393216 or substring(bytes from 1 for 3)<>decode('ffd8ff','hex')
       or substring(bytes from octet_length(bytes)-1 for 2)<>decode('ffd9','hex') then raise exception 'Ungültiges Foto.'; end if;
    body:=case when body='' then 'Foto' else '📷 '||body end;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text,84218));
  select * into m from public.chat_direct_messages where sender_id=actor and client_nonce=p_client_nonce;
  if found then
    if m.thread_id<>p_thread or m.content<>body or m.has_photo<>(bytes is not null) or m.deleted_at is not null
      or (bytes is not null and (select f.jpeg from public.chat_direct_photos f where f.message_id=m.id) is distinct from bytes)
      then raise exception 'Diese Nachricht wurde bereits verarbeitet.'; end if;
  else
    if t.blocked_a or t.blocked_b then raise exception 'Dieser Chat ist geschlossen.'; end if;
    if bytes is not null and (select count(*) from public.chat_direct_messages where sender_id=actor and has_photo and created_at>now()-interval '1 day')>=100
      then raise exception 'Das Tageslimit für Fotos ist erreicht.'; end if;
    insert into public.chat_direct_messages(thread_id,sender_id,client_nonce,content,has_photo) values(p_thread,actor,p_client_nonce,body,bytes is not null) returning * into m;
    if bytes is not null then insert into public.chat_direct_photos values(m.id,bytes); end if;
  end if;
  return jsonb_build_object('ok',true,'message',to_jsonb(m));
end $$;
create function public.chat_direct_read_photo(p_message_id uuid) returns text language sql stable security definer set search_path='' as $$
  select replace(encode(f.jpeg,'base64'),E'\n','') from public.chat_direct_photos f
  join public.chat_direct_messages m on m.id=f.message_id join public.chat_direct_threads t on t.id=m.thread_id
  where f.message_id=p_message_id and m.deleted_at is null and auth.uid() in (t.person_a,t.person_b);
$$;
create function public.chat_direct_delete(p_message_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.chat_direct_messages;
begin
  select * into m from public.chat_direct_messages where id=p_message_id and sender_id=auth.uid() for update;
  if not found then raise exception 'Diese Nachricht kann nicht gelöscht werden.'; end if;
  if m.deleted_at is null then
    delete from public.chat_direct_photos where message_id=m.id;
    update public.chat_direct_messages set content='Nachricht gelöscht',deleted_at=now() where id=m.id returning * into m;
  end if;
  return jsonb_build_object('ok',true,'message',to_jsonb(m));
end $$;
create function public.chat_direct_mark_read(p_thread uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.chat_direct_threads where id=p_thread and auth.uid() in (person_a,person_b)) then raise exception 'Chat nicht verfügbar.'; end if;
  update public.chat_direct_messages set read_at=now() where thread_id=p_thread and sender_id<>auth.uid() and read_at is null and deleted_at is null;
  return jsonb_build_object('ok',true);
end $$;

-- Existing job calls retain their foreign key. A direct call references only its personal conversation.
alter table public.chat_audio_calls alter column application_id drop not null,
  add column direct_thread_id uuid references public.chat_direct_threads(id) on delete cascade,
  add constraint chat_call_has_one_conversation check(num_nonnulls(application_id,direct_thread_id)=1);
create index chat_audio_calls_direct on public.chat_audio_calls(direct_thread_id) where direct_thread_id is not null;
create or replace function public.chat_call_writable(p_application_id uuid) returns boolean language sql stable set search_path='' as $$
  select exists(select 1 from public.applications where id=p_application_id and is_primary and conversation_state='open' and status in ('submitted','negotiating','accepted'))
  or exists(select 1 from public.chat_direct_threads where id=p_application_id and not blocked_a and not blocked_b and auth.uid() in (person_a,person_b));
$$;
create or replace function public.chat_start_call(p_application_id uuid,p_device uuid,p_call uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare actor uuid:=auth.uid(); partner uuid:=public.chat_partner(p_application_id); previous public.chat_audio_calls; direct_id uuid;
begin
  if partner is null or partner=actor or p_device is null or p_call is null then raise exception 'Anruf nicht möglich.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(least(actor,partner)::text,84219));
  perform pg_advisory_xact_lock(hashtextextended(greatest(actor,partner)::text,84219));
  select * into previous from public.chat_audio_calls where id=p_call;
  if found then
    if previous.caller=actor and coalesce(previous.application_id,previous.direct_thread_id)=p_application_id and previous.caller_device=p_device
      and public.chat_call_live(previous) then return previous.id; end if;
    raise exception 'Dieser Anruf ist beendet.';
  end if;
  if not public.chat_call_writable(p_application_id) or public.chat_call_availability(p_application_id)<>'available' then
    raise exception 'Die andere Person ist gerade nicht in JobBridge erreichbar.'; end if;
  if exists(select 1 from public.chat_audio_calls c where (c.caller in (actor,partner) or c.callee in (actor,partner))
            and public.chat_call_live(c)) then raise exception 'Es läuft bereits ein Anruf.'; end if;
  select id into direct_id from public.chat_direct_threads where id=p_application_id and actor in (person_a,person_b);
  insert into public.chat_audio_calls(id,application_id,direct_thread_id,caller,callee,caller_device,status)
    values(p_call,case when direct_id is null then p_application_id end,direct_id,actor,partner,p_device,'ringing'); return p_call;
end $$;
create or replace function public.chat_call_update(p_call uuid,p_device uuid,p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.chat_audio_calls; actor uuid:=auth.uid();
begin
  select * into c from public.chat_audio_calls where id=p_call and actor in (caller,callee) for update;
  if not found or p_device is null or (c.caller=actor and c.caller_device<>p_device)
    or (c.callee=actor and c.callee_device is not null and c.callee_device<>p_device) then raise exception 'Anruf nicht verfügbar.'; end if;
  if p_action='end' then update public.chat_audio_calls set status='ended' where id=c.id; return; end if;
  if not public.chat_call_live(c) or not public.chat_call_writable(coalesce(c.application_id,c.direct_thread_id)) then raise exception 'Dieser Anruf ist beendet.'; end if;
  if p_action='accept' and c.callee=actor and c.status='ringing' then
    update public.chat_audio_calls set callee_device=p_device,status='active',callee_seen=now(),caller_seen=now() where id=c.id;
  elsif p_action='keep' and c.status='active' then
    update public.chat_audio_calls set caller_seen=case when caller=actor then now() else caller_seen end,
      callee_seen=case when callee=actor then now() else callee_seen end where id=c.id;
  else raise exception 'Anruf nicht verfügbar.'; end if;
end $$;
create or replace function public.chat_current_call(p_device uuid) returns table(id uuid,application_id uuid,incoming boolean,status text,partner_name text)
language sql stable security definer set search_path = '' as $$
 select c.id,coalesce(c.application_id,c.direct_thread_id),c.callee=auth.uid(),c.status,coalesce(nullif(p.company_name,''),nullif(p.full_name,''),'Kontakt')
 from public.chat_audio_calls c join public.profiles p on p.id=case when c.caller=auth.uid() then c.callee else c.caller end
 where ((c.caller=auth.uid() and c.caller_device=p_device) or (c.callee=auth.uid() and (c.callee_device is null or c.callee_device=p_device)))
 and public.chat_call_live(c) and public.chat_call_writable(coalesce(c.application_id,c.direct_thread_id)) order by c.created_at desc limit 1;
$$;
create or replace function public.chat_audio_channel_allowed(p_topic text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.chat_audio_calls c where c.id=case when p_topic ~ '^jobbridge-call:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then substring(p_topic from 16)::uuid end
    and auth.uid() in (c.caller,c.callee) and c.status='active' and public.chat_call_live(c) and public.chat_call_writable(coalesce(c.application_id,c.direct_thread_id)));
$$;
do $$
declare sig regprocedure;
begin
  foreach sig in array array['public.chat_open_direct(uuid)'::regprocedure,'public.chat_direct_access(uuid)','public.chat_direct_block(uuid,boolean)',
    'public.chat_direct_profile(uuid)','public.chat_direct_inbox()','public.chat_direct_send(uuid,uuid,text,text)',
    'public.chat_direct_read_photo(uuid)','public.chat_direct_delete(uuid)','public.chat_direct_mark_read(uuid)'] loop
    execute format('revoke all on function %s from public,anon',sig);
    execute format('grant execute on function %s to authenticated',sig);
  end loop;
  if exists(select 1 from pg_publication where pubname='supabase_realtime' and not puballtables) then
    alter publication supabase_realtime add table public.chat_direct_messages;
  end if;
end $$;