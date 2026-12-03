-- Run in a disposable release-shaped database. All fixtures and notifications roll back.
begin;
set local plpgsql.check_asserts=on;
create temporary table native_chat_fixture as select gen_random_uuid() seeker,gen_random_uuid() provider,gen_random_uuid() outsider,
  gen_random_uuid() job,gen_random_uuid() app,gen_random_uuid() nonce,gen_random_uuid() call_id,
  gen_random_uuid() phone_a, gen_random_uuid() phone_b, null::uuid msg;
grant select,update on native_chat_fixture to authenticated;

insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
 select id,id::text||'@native-chat-test.invalid',now(),'{}' from native_chat_fixture f cross join lateral (values(f.seeker),(f.provider),(f.outsider)) u(id);
update public.profiles set full_name='Chat Fixture',street='Testweg',house_number='1',city='Teststadt',zip='00000',lat=0,lng=0,account_type='job_provider',provider_verification_status='verified',provider_verified_at=now()
where id=(select provider from native_chat_fixture);
update public.profiles set account_type='job_seeker',birthdate=(current_date-interval '19 years')::date,full_name='Fixture Applicant' where id=(select seeker from native_chat_fixture);
insert into public.jobs(id,posted_by,title,status) select job,provider,'Private chat fixture','filled' from native_chat_fixture;
insert into public.applications(id,job_id,user_id,is_primary,queue_position,status,last_activity_at)
 select app,job,seeker,true,1,'negotiating',now() from native_chat_fixture;

set local role authenticated;
do $$
declare f record; receipt jsonb; msg uuid; denied boolean:=false; image text:='/9j/4AAQ/9k='; topic text;
begin
 select * into f from native_chat_fixture;
 perform set_config('request.jwt.claim.sub',f.seeker::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',f.seeker,'role','authenticated')::text,true);
 assert public.chat_call_availability(f.app)='unknown';
 receipt:=public.chat_send_photo(f.app,f.nonce,image,'Testfoto');
 assert (receipt->>'ok')::boolean and (receipt->'message'->>'has_photo')::boolean;
 msg:=(receipt->'message'->>'id')::uuid; update native_chat_fixture set msg=msg_id from (select (receipt->'message'->>'id')::uuid as msg_id) x where true;
 assert receipt->'message'->>'content'='📷 Testfoto';
 assert (public.chat_send_photo(f.app,f.nonce,image,'Testfoto')->'message'->>'id')::uuid=msg;
 assert (select count(*)=1 from public.messages where application_id=f.app and client_nonce=f.nonce);
 perform public.chat_save_contact(f.app,true); perform public.chat_save_contact(f.app,true);
 assert (select count(*)=1 from public.chat_contacts() where profile_id=f.provider and can_write);
 perform public.chat_app_presence(f.phone_a,true);
 perform set_config('request.jwt.claim.sub',f.provider::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',f.provider,'role','authenticated')::text,true);
 assert public.chat_read_photo(msg)=image;
 assert (select count(*)=0 from public.chat_contacts());
 begin perform public.chat_delete_own_message(msg); exception when raise_exception then denied:=true; end; assert denied;
 perform public.chat_app_presence(f.phone_b,true);
 perform set_config('request.jwt.claim.sub',f.seeker::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',f.seeker,'role','authenticated')::text,true);
 assert public.chat_call_availability(f.app)='available';
 assert public.chat_start_call(f.app,f.phone_a,f.call_id)=f.call_id;
 assert public.chat_start_call(f.app,f.phone_a,f.call_id)=f.call_id;
 topic:='jobbridge-call:'||f.call_id;
 assert not public.chat_audio_channel_allowed(topic);
 perform set_config('request.jwt.claim.sub',f.provider::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',f.provider,'role','authenticated')::text,true);
 assert (select incoming and status='ringing' from public.chat_current_call(f.phone_b));
 perform public.chat_call_update(f.call_id,f.phone_b,'accept');
 assert public.chat_audio_channel_allowed(topic);
 perform set_config('request.jwt.claim.sub',f.outsider::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',f.outsider,'role','authenticated')::text,true);
 assert not public.chat_audio_channel_allowed(topic);
 assert public.chat_read_photo(msg) is null;
 assert (select count(*)=0 from public.chat_current_call(f.phone_a));
 denied:=false;
 begin perform public.chat_save_contact(f.app,true); exception when raise_exception then denied:=true; end; assert denied;
 perform set_config('request.jwt.claim.sub',f.seeker::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',f.seeker,'role','authenticated')::text,true);
 assert public.chat_audio_channel_allowed(topic);
 perform public.chat_call_update(f.call_id,f.phone_a,'end');
 assert not public.chat_audio_channel_allowed(topic);
 perform public.chat_delete_own_message(msg);
 assert public.chat_read_photo(msg) is null;
 assert (select content='Nachricht gelöscht' and deleted_at is not null from public.messages where id=msg);
end $$;
reset role;
update public.applications set conversation_state='closed' where id=(select app from native_chat_fixture);
set local role authenticated;
do $$
declare f record; result jsonb;
begin
 select * into f from native_chat_fixture;
 assert (select count(*)=1 from public.chat_contacts() where not can_write and profile_id=f.provider);
 result:=public.chat_send_photo(f.app,gen_random_uuid(),'/9j/4AAQ/9k=',null);
 assert not (result->>'ok')::boolean;
end $$;
-- A personal chat can outlive the job. Opening a contact alone never produces an empty recipient inbox row.
do $$
declare f record; thread uuid; nonce uuid:=gen_random_uuid(); photo uuid; reply uuid; call_id uuid:=gen_random_uuid(); denied boolean:=false;
begin
  select * into f from native_chat_fixture;
  thread:=public.chat_open_direct(f.provider);
  assert public.chat_open_direct(f.provider)=thread;
  assert (select count(*)=0 from public.chat_direct_inbox());
  assert (public.chat_direct_access(thread)->>'can_write')::boolean;
  assert (select profile_id=f.provider from public.chat_direct_profile(thread));
  reply:=(public.chat_direct_send(thread,nonce,'Hallo')#>>'{message,id}')::uuid;
  assert (public.chat_direct_send(thread,nonce,'Hallo')#>>'{message,id}')::uuid=reply;
  photo:=(public.chat_direct_send(thread,gen_random_uuid(),'Hochkant','/9j/4AAQ/9k=')#>>'{message,id}')::uuid;
  assert public.chat_start_call(thread,f.phone_a,call_id)=call_id;
  perform set_config('request.jwt.claim.sub',f.provider::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',f.provider,'role','authenticated')::text,true);
  assert (select count(*)=2 from public.chat_direct_messages where thread_id=thread);
  assert public.chat_direct_read_photo(photo)='/9j/4AAQ/9k=';
  assert (select unread=2 and profile_id=f.seeker from public.chat_direct_inbox() where thread_id=thread);
  perform public.chat_direct_mark_read(thread);
  assert (select unread=0 from public.chat_direct_inbox() where thread_id=thread);
  perform public.chat_direct_send(thread,gen_random_uuid(),'Hallo zurück');
  perform public.chat_save_contact(thread,true);
  assert public.chat_open_direct(f.seeker)=thread;
  assert (select incoming and application_id=thread from public.chat_current_call(f.phone_b));
  perform public.chat_call_update(call_id,f.phone_b,'accept');
  assert public.chat_audio_channel_allowed('jobbridge-call:'||call_id);
  perform public.chat_direct_block(thread,true);
  assert not public.chat_audio_channel_allowed('jobbridge-call:'||call_id);
  begin perform public.chat_direct_delete(reply); exception when raise_exception then denied:=true; end; assert denied;
  perform set_config('request.jwt.claim.sub',f.seeker::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',f.seeker,'role','authenticated')::text,true);
  assert not (public.chat_direct_access(thread)->>'can_write')::boolean;
  perform public.chat_direct_block(thread,false);
  denied:=false; begin perform public.chat_direct_send(thread,gen_random_uuid(),'Gesperrt'); exception when raise_exception then denied:=true; end; assert denied;
  perform public.chat_direct_delete(photo); assert public.chat_direct_read_photo(photo) is null;
  assert not (public.send_application_message(f.app,'Alter Job',gen_random_uuid())->>'ok')::boolean;
  perform set_config('request.jwt.claim.sub',f.outsider::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',f.outsider,'role','authenticated')::text,true);
  assert not exists(select 1 from public.chat_direct_messages where thread_id=thread);
  assert not exists(select 1 from public.chat_direct_inbox());
  assert not exists(select 1 from public.chat_direct_profile(thread));
  assert public.chat_direct_access(thread) is null;
  denied:=false; begin perform public.chat_open_direct(f.provider); exception when raise_exception then denied:=true; end; assert denied;
end $$;
reset role;
update public.applications set close_action='waitlist_retired' where id=(select app from native_chat_fixture);
set local role authenticated;
do $$
declare f record; denied boolean:=false;
begin
  select * into f from native_chat_fixture;
  perform set_config('request.jwt.claim.sub',f.seeker::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',f.seeker,'role','authenticated')::text,true);
  perform public.chat_save_contact(f.app,false);
  begin perform public.chat_save_contact(f.app,true); exception when raise_exception then denied:=true; end;
  assert denied;
end $$;
rollback;
