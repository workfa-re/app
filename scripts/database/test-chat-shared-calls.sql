-- The selected answering device, not another installation belonging to the contact, determines the transport.
begin;
set local plpgsql.check_asserts=on;
create temporary table shared_fixture as select gen_random_uuid() a,gen_random_uuid() b,gen_random_uuid() guest,
 gen_random_uuid() other,gen_random_uuid() thread,gen_random_uuid() caller_device,gen_random_uuid() receiver,gen_random_uuid() call;
grant select on shared_fixture to authenticated;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
 select id,id::text||'@call-test.invalid',now(),'{}' from shared_fixture f cross join lateral (values(f.a),(f.b),(f.guest)) users(id);
insert into public.chat_direct_threads(id,person_a,person_b) select thread,least(a,b),greatest(a,b) from shared_fixture;
insert into public.chat_saved_contacts(owner_id,contact_id) select b,guest from shared_fixture;
set local role authenticated;
do $$
declare f record; info jsonb; room uuid; denied boolean; revision integer; call_id uuid;
begin
 select * into f from shared_fixture;
 perform set_config('request.jwt.claim.sub',f.b::text,true);
 perform public.chat_rtc_presence(f.receiver,'ios',true);
 for revision in 1..3 loop
   call_id:=gen_random_uuid();
   perform set_config('request.jwt.claim.sub',f.a::text,true);
   perform public.chat_rtc_presence(f.caller_device,'web',true);
   if revision=3 then perform public.chat_rtc_start(f.thread,f.caller_device,call_id,'audio');
   else perform public.chat_rtc_start_shared(f.thread,f.caller_device,call_id,'audio'); end if;
   perform set_config('request.jwt.claim.sub',f.b::text,true);
   if revision=2 then perform public.chat_rtc_update(call_id,f.receiver,'accept');
   else perform public.chat_rtc_accept_shared(call_id,f.receiver); end if;
   info:=public.chat_rtc_transport(call_id,f.receiver);
   if revision=1 then
     assert info->>'transport'='room' and (info->>'canInvite')::boolean and not (info->>'canManage')::boolean;
     room:=(info->>'meetingId')::uuid;
     perform public.chat_meeting('invite',room,p_contact=>f.guest);
     perform public.chat_meeting('invite',room,p_contact=>f.guest);
     assert (select count(*)=1 from public.chat_direct_messages where content='Zum Anruf beitreten'||chr(10)||'https://my.jobbridge.app/app-home/meeting/'||room);
     denied:=false;begin perform public.chat_rtc_transport(call_id,f.other);exception when raise_exception then denied:=true;end; assert denied;
     perform set_config('request.jwt.claim.sub',f.guest::text,true);
     assert public.chat_meeting('join',room)->>'meetingId'=room::text;
     denied:=false;begin perform public.chat_rtc_transport(call_id,f.receiver);exception when raise_exception then denied:=true;end; assert denied;
     perform set_config('request.jwt.claim.sub',f.a::text,true);
     assert (public.chat_rtc_transport(call_id,f.caller_device)->>'meetingId')::uuid=room;
   else assert info->>'transport'='peer'; end if;
   perform set_config('request.jwt.claim.sub',f.b::text,true);
   perform public.chat_rtc_update(call_id,f.receiver,'end');
 end loop;
 assert (public.chat_meeting('join',room)->>'requireOccupant')::boolean;
 assert not has_function_privilege('authenticated','public.chat_meeting_core(text,uuid,uuid,uuid)','execute');
 assert not has_function_privilege('authenticated','public.chat_shared_finished_rooms(uuid)','execute');
end $$;
reset role;
set local role service_role;
do $$ declare retired uuid;begin
 select generation into strict retired from public.chat_shared_finished_rooms();
 perform public.chat_shared_finished_rooms(retired);
 assert not exists(select from public.chat_shared_finished_rooms());
end $$;
rollback;
