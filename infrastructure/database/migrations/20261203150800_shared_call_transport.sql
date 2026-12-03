-- The caller and the device which actually answers both opt in. Old binaries retain their negotiated peer connection.
create table chat_media_private.shared_calls (
 call_id uuid primary key references public.chat_audio_calls(id) on delete cascade,
 shared boolean not null default false
);
alter table chat_media_private.shared_calls enable row level security;
revoke all on chat_media_private.shared_calls from public, anon, authenticated, service_role;

create function public.chat_rtc_start_shared(p_application_id uuid,p_device uuid,p_call uuid,p_kind text)
 returns uuid language plpgsql security definer set search_path='' as $$
begin
 perform public.chat_rtc_start(p_application_id,p_device,p_call,p_kind);
 insert into chat_media_private.shared_calls(call_id)
 select id from public.chat_audio_calls where id=p_call and status='ringing'
 on conflict do nothing;
 return p_call;
end $$;

create function public.chat_rtc_accept_shared(p_call uuid,p_device uuid)
 returns void language plpgsql security definer set search_path='' as $$
declare c public.chat_audio_calls; room_id uuid;
begin
 select * into c from public.chat_audio_calls where id=p_call and callee=auth.uid() for update;
 if c.status='active' and c.callee_device=p_device then return; end if;
 perform public.chat_rtc_update(p_call,p_device,'accept');
 update chat_media_private.shared_calls set shared=true where call_id=p_call;
 if found then
   insert into chat_meeting_private.rooms(call_id,host) values(c.id,c.caller) returning id into room_id;
   insert into chat_meeting_private.members values(room_id,c.caller,true),(room_id,c.callee,true);
 end if;
end $$;

create function public.chat_rtc_transport(p_call uuid,p_device uuid)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.chat_audio_calls;
begin
 select * into c from public.chat_audio_calls where id=p_call and status='active'
 and ((caller=auth.uid() and caller_device=p_device) or (callee=auth.uid() and callee_device=p_device))
 and public.chat_call_live(chat_audio_calls) and public.chat_call_writable(coalesce(application_id,direct_thread_id));
 if c.id is null then raise exception 'Anruf nicht verfügbar.'; end if;
 if exists(select from chat_media_private.shared_calls where call_id=c.id and shared) then
   return public.chat_meeting('find',p_call=>c.id) || jsonb_build_object('transport','room');
 end if;
 return jsonb_build_object('transport','peer');
end $$;

alter function public.chat_meeting(text,uuid,uuid,uuid) rename to chat_meeting_core;
revoke all on function public.chat_meeting_core(text,uuid,uuid,uuid) from public,anon,authenticated;
create function public.chat_meeting(p_action text,p_meeting uuid default null,p_call uuid default null,p_contact uuid default null)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); info jsonb; member_exists boolean; original boolean; thread uuid; shared_ended boolean;
begin
 if p_action='invite' then
   info:=public.chat_meeting_core('resolve',p_meeting);
   select original_member into original from chat_meeting_private.members where room_id=p_meeting and member_id=actor;
   select exists(select from chat_meeting_private.members where room_id=p_meeting and member_id=p_contact) into member_exists;
   if member_exists and original then return info || jsonb_build_object('canInvite',true); end if;
   if original and not (info->>'canManage')::boolean then
     if p_contact is null or not exists(select from public.chat_saved_contacts where owner_id=actor and contact_id=p_contact)
       or exists(select from public.chat_direct_threads t join chat_meeting_private.members m on m.room_id=p_meeting
         and (t.person_a,t.person_b)=(least(m.member_id,p_contact),greatest(m.member_id,p_contact)) where t.blocked_a or t.blocked_b)
       or (select count(*) from chat_meeting_private.members where room_id=p_meeting)>=12 then raise exception 'Einladung nicht möglich.'; end if;
     insert into chat_meeting_private.members values(p_meeting,p_contact,false);
     info:=public.chat_meeting_core('resolve',p_meeting);
   else
     info:=public.chat_meeting_core('invite',p_meeting,p_call,p_contact);
   end if;
   thread:=public.chat_open_direct(p_contact);
   perform public.chat_direct_send(thread,gen_random_uuid(),'Zum Anruf beitreten'||chr(10)||'https://app.workfa.re/app-home/meeting/'||p_meeting::text);
 else
   info:=public.chat_meeting_core(p_action,p_meeting,p_call,p_contact);
 end if;
 select original_member into original from chat_meeting_private.members where room_id=(info->>'meetingId')::uuid and member_id=actor;
 select not public.chat_call_live(c) into shared_ended
 from chat_meeting_private.rooms r join chat_media_private.shared_calls s on s.call_id=r.call_id and s.shared
 join public.chat_audio_calls c on c.id=r.call_id where r.id=(info->>'meetingId')::uuid;
 return info || jsonb_build_object('canInvite',coalesce(original,false),'requireOccupant',coalesce(shared_ended,false));
end $$;

revoke all on function public.chat_rtc_start_shared(uuid,uuid,uuid,text),public.chat_rtc_accept_shared(uuid,uuid),
 public.chat_rtc_transport(uuid,uuid),public.chat_meeting(text,uuid,uuid,uuid) from public,anon;
grant execute on function public.chat_rtc_start_shared(uuid,uuid,uuid,text),public.chat_rtc_accept_shared(uuid,uuid),
 public.chat_rtc_transport(uuid,uuid),public.chat_meeting(text,uuid,uuid,uuid) to authenticated;

-- Once the original pair has hung up, an occupied group may continue. Retire
-- vacant shared calls so an old link cannot create a fresh session.
create function public.chat_shared_finished_rooms(p_empty uuid default null)
 returns table(generation uuid) language plpgsql security definer set search_path='' as $$
begin
 if p_empty is not null then
   update chat_meeting_private.rooms r set closed=true
   from chat_media_private.shared_calls s,public.chat_audio_calls c
   where r.generation=p_empty and not r.closed and s.call_id=r.call_id and s.shared and c.id=r.call_id
     and not public.chat_call_live(c);
   return;
 end if;
 return query select r.generation from chat_meeting_private.rooms r
 join chat_media_private.shared_calls s on s.call_id=r.call_id and s.shared
 join public.chat_audio_calls c on c.id=r.call_id where not r.closed and not public.chat_call_live(c)
 order by r.expires_at;
end $$;
revoke all on function public.chat_shared_finished_rooms(uuid) from public,anon,authenticated;
grant execute on function public.chat_shared_finished_rooms(uuid) to service_role;
