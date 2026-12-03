-- Disposable release-shaped database. No external HTTP requests; fixtures and broadcasts roll back.
begin;
set local plpgsql.check_asserts=on;
create temporary table voip_test as select gen_random_uuid() caller,gen_random_uuid() recipient,gen_random_uuid() outsider,
  gen_random_uuid() thread,gen_random_uuid() a_device,gen_random_uuid() b_device,gen_random_uuid() ipad,gen_random_uuid() call,gen_random_uuid() pinned;
create temporary table claimed_rings(call_id uuid,device uuid,lease uuid);
grant select on voip_test to authenticated, service_role;
grant select,insert,delete on claimed_rings to service_role;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
select id,id::text||'@push-test.invalid',now(),'{}' from voip_test f cross join lateral (values(f.caller),(f.recipient),(f.outsider)) u(id);
insert into public.chat_direct_threads(id,person_a,person_b) select thread,least(caller,recipient),greatest(caller,recipient) from voip_test;
delete from chat_media_private.voip_worker_heartbeat;

do $$ declare role_name text; sig text; begin
 foreach role_name in array array['anon','authenticated'] loop
   foreach sig in array array['public.chat_voip_ring_claim(text[])','public.chat_voip_ring_target(uuid,uuid,uuid)',
     'public.chat_voip_ring_finish(uuid,uuid,uuid,text,text)'] loop
     assert not has_function_privilege(role_name,sig,'execute');
   end loop;
   assert not has_schema_privilege(role_name,'chat_media_private','USAGE');
   assert not has_table_privilege(role_name,'chat_media_private.voip_ring_queue','SELECT');
 end loop;
 assert (select not polpermissive from pg_policy where polname='voip_worker_private_topic' and polrelid='realtime.messages'::regclass);
end $$;

set local role authenticated;
do $$ declare f record; denied boolean:=false; begin
 select * into f from voip_test;
 perform set_config('request.jwt.claim.sub',f.recipient::text,true);
 perform public.chat_voip_register(f.b_device,repeat('ab',32),'sandbox',f.recipient);
 perform public.chat_voip_register(f.ipad,repeat('cd',32),'sandbox',f.recipient);
 begin perform public.chat_voip_register(f.b_device,repeat('ef',32),'sandbox',f.outsider);
 exception when raise_exception then denied:=true; end;
 assert denied;
 perform set_config('request.jwt.claim.sub',f.caller::text,true);
 perform public.chat_rtc_presence(f.a_device,'web',true);
 assert public.chat_rtc_availability(f.thread,true)='offline','Push requires a live worker in the correct environment';
end $$;

reset role;
set local role service_role;
select count(*) from public.chat_voip_ring_claim(array['production']);
reset role;
set local role authenticated;
do $$ declare f record; begin
 select * into f from voip_test; perform set_config('request.jwt.claim.sub',f.caller::text,true);
 assert public.chat_rtc_availability(f.thread,true)='offline','Production worker cannot handle a sandbox token';
end $$;
reset role;
set local role service_role;
select count(*) from public.chat_voip_ring_claim(array['sandbox']);
reset role;
set local role authenticated;
do $$ declare f record; begin
 select * into f from voip_test; perform set_config('request.jwt.claim.sub',f.caller::text,true);
 assert public.chat_rtc_availability(f.thread,true)='available';
 perform public.chat_rtc_start(f.thread,f.a_device,f.call,'video');
 perform set_config('request.jwt.claim.sub',f.recipient::text,true);
 assert exists(select from public.chat_rtc_current(f.b_device) where id=f.call and incoming);
 assert not exists(select from public.chat_rtc_current(gen_random_uuid()));
 perform set_config('request.jwt.claim.sub',f.outsider::text,true);
 assert not exists(select from public.chat_rtc_current(f.b_device));
end $$;
reset role;

set local role service_role;
insert into claimed_rings select * from public.chat_voip_ring_claim(array['sandbox']);
do $$ declare f record; iphone uuid; tablet uuid; begin
 select * into f from voip_test;
 assert (select count(*)=2 from claimed_rings where call_id=f.call);
 select lease into strict iphone from claimed_rings where device=f.b_device;
 select lease into strict tablet from claimed_rings where device=f.ipad;
 assert not exists(select from public.chat_voip_ring_claim(array['sandbox']));
 assert not exists(select from public.chat_voip_ring_target(f.call,f.b_device,gen_random_uuid()));
 assert (select owner_id=f.recipient and kind='video' and token=repeat('ab',32) from public.chat_voip_ring_target(f.call,f.b_device,iphone));
 perform public.chat_voip_ring_finish(f.call,f.b_device,gen_random_uuid(),'sent');
 assert exists(select from public.chat_voip_ring_target(f.call,f.b_device,iphone)), 'Forged ack modified another lease';
 perform public.chat_voip_ring_finish(f.call,f.b_device,iphone,'sent');
 perform public.chat_voip_ring_finish(f.call,f.ipad,tablet,'retry');
 assert not exists(select from public.chat_voip_ring_target(f.call,f.ipad,tablet));
 assert not exists(select from public.chat_voip_ring_claim(array['sandbox'])), 'Retry ignored backoff';
end $$;
reset role;
update chat_media_private.voip_ring_attempts a set retry_at=now()-interval '1 second' from voip_test f where a.device=f.ipad;

set local role service_role;
do $$ declare f record; retry record; old_lease uuid; begin
 select * into f from voip_test;
 select * into strict retry from public.chat_voip_ring_claim(array['sandbox']);
 select lease into strict old_lease from claimed_rings where device=f.ipad;
 assert retry.device=f.ipad and retry.lease<>old_lease, 'A successful device must not be notified again';
 perform public.chat_voip_ring_finish(f.call,f.ipad,old_lease,'expired',encode(sha256(convert_to(repeat('cd',32),'UTF8')),'hex'));
 assert exists(select from public.chat_voip_ring_target(f.call,f.ipad,retry.lease)), 'Stale worker invalidated a new claim';
end $$;

reset role;
set local role authenticated;
do $$ declare f record; begin
 select * into f from voip_test;
 perform set_config('request.jwt.claim.sub',f.recipient::text,true);
 perform public.chat_rtc_update(f.call,f.b_device,'accept');
end $$;
reset role;
do $$ declare f record; begin
 select * into f from voip_test;
 assert not exists(select from chat_media_private.voip_ring_queue where call_id=f.call);
 assert not exists(select from chat_media_private.voip_ring_attempts where call_id=f.call);
 update chat_media_private.voip_worker_heartbeat set last_seen=now()-interval '1 minute';
 perform set_config('request.jwt.claim.sub',f.caller::text,true);
 assert public.chat_rtc_availability(f.thread,true)='offline','Stale worker advertised push reachability';
end $$;
-- A ring restricted to one installation must not be sent to another installation of the same account.
set local role service_role;
select count(*) from public.chat_voip_ring_claim(array['sandbox']);
reset role;
set local role authenticated;
do $$ declare f record; begin
 select * into f from voip_test;
 perform set_config('request.jwt.claim.sub',f.caller::text,true);
 perform public.chat_rtc_update(f.call,f.a_device,'end');
 perform public.chat_rtc_start(f.thread,f.a_device,f.pinned,'audio');
end $$;
reset role;
update public.chat_audio_calls c set callee_device=f.b_device from voip_test f where c.id=f.pinned;
set local role service_role;
insert into claimed_rings select * from public.chat_voip_ring_claim(array['sandbox']);
do $$ declare f record; l uuid; begin
 select * into f from voip_test;
 select lease into strict l from claimed_rings where call_id=f.pinned;
 assert (select device=f.b_device from public.chat_voip_ring_target(f.pinned,f.b_device,l));
 assert not exists(select from public.chat_voip_ring_target(f.pinned,f.ipad,l));
end $$;
reset role;
update public.chat_audio_calls c set callee_device=f.ipad from voip_test f where c.id=f.pinned;
set local role service_role;
do $$ declare f record; l uuid; begin
 select * into f from voip_test;
 select lease into strict l from claimed_rings where call_id=f.pinned;
 assert not exists(select from public.chat_voip_ring_target(f.pinned,f.b_device,l)), 'Restrictions changed after claim; recheck before sending';
end $$;
reset role;
rollback;
