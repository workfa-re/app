-- An invitation URL identifies a room. Membership and sign-in authorize every device separately.
create schema if not exists chat_meeting_private;
revoke all on schema chat_meeting_private from public,anon,authenticated;
create table chat_meeting_private.rooms (
 id uuid primary key default gen_random_uuid(), call_id uuid not null unique references public.chat_audio_calls(id) on delete cascade,
 host uuid not null references public.profiles(id) on delete cascade,
 generation uuid not null default gen_random_uuid(), expires_at timestamptz not null default now() + interval '2 hours',
 closed boolean not null default false
);
create table chat_meeting_private.members (
 room_id uuid not null references chat_meeting_private.rooms(id) on delete cascade,
 member_id uuid not null references public.profiles(id) on delete cascade,
 original_member boolean not null, primary key(room_id,member_id)
);
create table chat_meeting_private.retired (
 generation uuid primary key, created_at timestamptz not null default now()
);
alter table chat_meeting_private.rooms enable row level security;
alter table chat_meeting_private.members enable row level security;
alter table chat_meeting_private.retired enable row level security;
revoke all on all tables in schema chat_meeting_private from public,anon,authenticated,service_role;

create function chat_meeting_private.allowed(p_room uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from chat_meeting_private.rooms r join public.chat_audio_calls c on c.id=r.call_id
 where r.id=p_room and not r.closed and r.expires_at>now() and (
 exists(select from public.applications a join public.jobs j on j.id=a.job_id where a.id=c.application_id and a.is_primary
   and a.conversation_state='open' and a.status in ('submitted','negotiating','accepted')
   and (a.user_id,j.posted_by) in ((c.caller,c.callee),(c.callee,c.caller)))
 or exists(select from public.chat_direct_threads t where t.id=c.direct_thread_id and not t.blocked_a and not t.blocked_b
   and (t.person_a,t.person_b)=(least(c.caller,c.callee),greatest(c.caller,c.callee))))
 and not exists(select from public.chat_direct_threads t
   join chat_meeting_private.members a on a.room_id=r.id and a.member_id=t.person_a
   join chat_meeting_private.members b on b.room_id=r.id and b.member_id=t.person_b
   where t.blocked_a or t.blocked_b));
$$;

create function chat_meeting_private.retire() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then insert into chat_meeting_private.retired values(old.generation,now()) on conflict do nothing; return old; end if;
 if (not old.closed and new.closed) or old.generation<>new.generation then
  insert into chat_meeting_private.retired values(old.generation,now()) on conflict do nothing;
 end if;
 return new;
end $$;
create trigger retire_chat_meeting before delete or update of generation,closed on chat_meeting_private.rooms
 for each row execute function chat_meeting_private.retire();

create function public.chat_meeting(p_action text, p_meeting uuid default null, p_call uuid default null,p_contact uuid default null)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); c public.chat_audio_calls; r chat_meeting_private.rooms; names jsonb;
begin
 if actor is null then raise exception 'Meeting nicht verfügbar.'; end if;
 if p_action='create' then
   select * into c from public.chat_audio_calls where id=p_call and actor in(caller,callee)
    and status='active' and rtc_kind is not null and public.chat_call_live(chat_audio_calls)
    and public.chat_call_writable(coalesce(application_id,direct_thread_id)) for update;
   if not found then raise exception 'Meeting nicht verfügbar.'; end if;
   insert into chat_meeting_private.rooms(call_id,host) values(c.id,actor) on conflict(call_id) do nothing;
   select * into r from chat_meeting_private.rooms where call_id=c.id for update;
   insert into chat_meeting_private.members values(r.id,c.caller,true),(r.id,c.callee,true) on conflict do nothing;
 else
   select rooms.* into r from chat_meeting_private.rooms rooms join chat_meeting_private.members m on m.room_id=rooms.id and m.member_id=actor
    where rooms.id=p_meeting or (p_action='find' and rooms.call_id=p_call) for update of rooms;
 end if;
 if r.id is null or not chat_meeting_private.allowed(r.id) then raise exception 'Meeting nicht verfügbar.'; end if;
 if p_action in ('invite','revoke','close') and r.host<>actor then raise exception 'Meeting nicht verfügbar.'; end if;
 if p_action='invite' then
   if p_contact is null or p_contact=actor or not exists(select from public.chat_saved_contacts where owner_id=actor and contact_id=p_contact)
      or exists(select from public.chat_direct_threads t join chat_meeting_private.members m on m.room_id=r.id
         and (t.person_a,t.person_b)=(least(m.member_id,p_contact),greatest(m.member_id,p_contact)) where t.blocked_a or t.blocked_b)
      or (select count(*) from chat_meeting_private.members where room_id=r.id)>=12 then raise exception 'Einladung nicht möglich.'; end if;
   insert into chat_meeting_private.members values(r.id,p_contact,false) on conflict do nothing;
 elsif p_action='revoke' then
   delete from chat_meeting_private.members where room_id=r.id and member_id=p_contact and not original_member;
   if found then update chat_meeting_private.rooms set generation=gen_random_uuid() where id=r.id returning * into r; end if;
 elsif p_action='close' then update chat_meeting_private.rooms set closed=true where id=r.id;
 elsif p_action is null or p_action not in('create','resolve','join','find') then raise exception 'Meeting nicht verfügbar.';
 end if;
 select jsonb_agg(jsonb_build_object('id',p.id,'name',coalesce(nullif(p.company_name,''),nullif(p.full_name,''),'Kontakt'),
   'removable',not m.original_member) order by m.original_member desc,p.id) into names
 from chat_meeting_private.members m join public.profiles p on p.id=m.member_id where m.room_id=r.id;
 return jsonb_build_object('meetingId',r.id,'generation',r.generation,'canManage',r.host=actor,'expiresAt',r.expires_at,
   'members',names,'name',coalesce((select coalesce(nullif(company_name,''),nullif(full_name,'')) from public.profiles where id=actor),'Kontakt'));
end $$;

create function public.chat_meeting_sweep(p_finished uuid default null) returns table(generation uuid)
language plpgsql security definer set search_path='' as $$
begin
 if p_finished is not null then delete from chat_meeting_private.retired where retired.generation=p_finished; return; end if;
 update chat_meeting_private.rooms r set closed=true where not closed and not chat_meeting_private.allowed(r.id);
 return query select d.generation from chat_meeting_private.retired d order by d.created_at limit 64;
end $$;
create index live_chat_meeting_expiry on chat_meeting_private.rooms(expires_at) where not closed;
revoke all on all functions in schema chat_meeting_private from public,anon,authenticated,service_role;
revoke all on function public.chat_meeting(text,uuid,uuid,uuid),public.chat_meeting_sweep(uuid) from public,anon,authenticated;
grant execute on function public.chat_meeting(text,uuid,uuid,uuid) to authenticated;
grant execute on function public.chat_meeting_sweep(uuid) to service_role;
