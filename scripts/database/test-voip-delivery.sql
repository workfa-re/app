-- Run against an isolated release schema with Vault and pg_net. The HTTP queue and fixtures roll back.
begin;
set local plpgsql.check_asserts=on;
create temporary table voip_test as select gen_random_uuid() caller, gen_random_uuid() recipient, gen_random_uuid() outsider,
  gen_random_uuid() thread,gen_random_uuid() a_device,gen_random_uuid() b_device,gen_random_uuid() call;
grant select on voip_test to authenticated, service_role;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
select id,id::text||'@push-test.invalid',now(),'{}' from voip_test f cross join lateral (values(f.caller),(f.recipient),(f.outsider)) u(id);
insert into public.chat_direct_threads(id,person_a,person_b) select thread,least(caller,recipient),greatest(caller,recipient) from voip_test;

set local role authenticated;
do $$
declare f record;
begin
 select * into f from voip_test;
 perform set_config('request.jwt.claim.sub',f.recipient::text,true);
 perform public.chat_voip_register(f.b_device,repeat('ab',32),'sandbox',f.recipient);
 begin
   perform public.chat_voip_register(f.b_device,repeat('cd',32),'sandbox',f.outsider);
   assert false,'cannot register for another identity';
 exception when raise_exception then null; end;
 assert not has_function_privilege(current_user,'public.chat_voip_dispatch_targets(uuid)','execute');
 perform set_config('request.jwt.claim.sub',f.caller::text,true);
 perform public.chat_rtc_presence(f.a_device,'web',true);
 assert public.chat_rtc_availability(f.thread,true)='offline','do not advertise unconfigured push';
end $$;
reset role;
select vault.create_secret('https://example.invalid/api/chat/voip','jobbridge_voip_dispatch_url');
select vault.create_secret(repeat('x',48),'jobbridge_voip_dispatch_secret');
set local role authenticated;
do $$
declare f record;
begin
 select * into f from voip_test;
 perform set_config('request.jwt.claim.sub',f.caller::text,true);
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
do $$
declare f record;
begin
 select * into f from voip_test;
 assert (select count(*)=1 from public.chat_voip_dispatch_targets(f.call) where owner_id=f.recipient and device=f.b_device and kind='video');
 perform public.chat_voip_drop_token(f.recipient,f.b_device,repeat('cd',32));
 assert (select count(*)=1 from public.chat_voip_dispatch_targets(f.call));
end $$;
reset role;
set local role authenticated;
do $$
declare f record;
begin
 select * into f from voip_test;
 perform set_config('request.jwt.claim.sub',f.recipient::text,true);
 perform public.chat_rtc_update(f.call,f.b_device,'accept');
 perform public.chat_voip_unregister(f.b_device);
end $$;
reset role;
do $$ begin
  assert not exists(select from public.chat_voip_dispatch_targets((select call from voip_test)));
  assert not exists(select from chat_media_private.voip_installations where owner_id=(select recipient from voip_test));
  assert exists(select from net.http_request_queue where url='https://example.invalid/api/chat/voip');
end $$;
rollback;
