-- Disposable migrated database. All accounts, device registrations and calls roll back together.
begin;
set local plpgsql.check_asserts=on;
create temporary table meeting_fixture as select gen_random_uuid() a, gen_random_uuid() b,gen_random_uuid() outsider,
 gen_random_uuid() guest,gen_random_uuid() thread,gen_random_uuid() web,gen_random_uuid() ios,gen_random_uuid() call;
grant select on meeting_fixture to authenticated,service_role;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
 select id,id::text||'@meeting-test.invalid',now(),'{}' from meeting_fixture f cross join lateral (values(f.a),(f.b),(f.outsider),(f.guest)) users(id);
insert into public.chat_direct_threads(id,person_a,person_b) select thread,least(a,b),greatest(a,b) from meeting_fixture;
insert into public.chat_saved_contacts(owner_id,contact_id) select a,guest from meeting_fixture;
set local role authenticated;
do $$
declare f record; room uuid; latest jsonb; generation uuid; denied boolean;
begin
 select * into f from meeting_fixture;
 perform set_config('request.jwt.claim.sub',f.b::text,true);
 perform public.chat_rtc_presence(f.ios,'ios',true);
 perform public.chat_rtc_foreground(f.ios,true);
 perform set_config('request.jwt.claim.sub',f.a::text,true);
 perform public.chat_rtc_presence(f.web,'web',true);
 perform public.chat_rtc_start(f.thread,f.web,f.call,'audio');
 denied:=false;
 begin perform public.chat_meeting('create',p_call=>f.call); exception when raise_exception then denied:=true;end; assert denied;
 perform set_config('request.jwt.claim.sub',f.b::text,true);
 assert public.chat_rtc_foreground_ring(f.call,f.ios);
 assert not public.chat_rtc_foreground_ring(f.call,f.web);
 perform public.chat_rtc_update(f.call,f.ios,'accept');
 perform set_config('request.jwt.claim.sub',f.a::text,true);
 latest:=public.chat_meeting('create',p_call=>f.call); room:=(latest->>'meetingId')::uuid; generation:=(latest->>'generation')::uuid;
 assert (latest->>'canManage')::boolean;
 assert (public.chat_meeting('create',p_call=>f.call)->>'meetingId')::uuid=room;
 assert jsonb_array_length(latest->'members')=2;
 perform public.chat_rtc_update(f.call,f.web,'end');
 perform set_config('request.jwt.claim.sub',f.b::text,true);
 assert (public.chat_meeting('find',p_call=>f.call)->>'meetingId')::uuid=room;
 assert not (public.chat_meeting('join',room)->>'canManage')::boolean;
 denied:=false;begin perform public.chat_meeting('close',room);exception when raise_exception then denied:=true;end;assert denied;
 perform set_config('request.jwt.claim.sub',f.outsider::text,true);
 denied:=false;begin perform public.chat_meeting('join',room);exception when raise_exception then denied:=true;end;assert denied;
 perform set_config('request.jwt.claim.sub',f.a::text,true);
 denied:=false;begin perform public.chat_meeting('invite',room,p_contact=>f.outsider);exception when raise_exception then denied:=true;end;assert denied;
 perform public.chat_meeting('invite',room,p_contact=>f.guest);
 perform set_config('request.jwt.claim.sub',f.guest::text,true);
 assert (public.chat_meeting('join',room)->>'meetingId')::uuid=room;
 perform set_config('request.jwt.claim.sub',f.a::text,true);
 latest:=public.chat_meeting('revoke',room,p_contact=>f.guest); assert (latest->>'generation')::uuid<>generation;
 perform set_config('request.jwt.claim.sub',f.guest::text,true);
 denied:=false;begin perform public.chat_meeting('join',room);exception when raise_exception then denied:=true;end;assert denied;
 perform set_config('request.jwt.claim.sub',f.b::text,true);
 perform public.chat_direct_block(f.thread,true);
 denied:=false;begin perform public.chat_meeting('join',room);exception when raise_exception then denied:=true;end;assert denied;
 assert not has_function_privilege('authenticated','public.chat_meeting_sweep(uuid)','execute');
end $$;
reset role;
set local role service_role;
do $$declare old_generation uuid;begin
 assert (select count(*)=2 from public.chat_meeting_sweep());
 for old_generation in select generation from public.chat_meeting_sweep() loop perform public.chat_meeting_sweep(old_generation);end loop;
 assert not exists(select from public.chat_meeting_sweep());
end $$;
rollback;
