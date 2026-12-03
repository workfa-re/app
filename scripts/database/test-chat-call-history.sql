-- Isolated participants. The transaction is rolled back.
begin;
set local plpgsql.check_asserts=on;
create temporary table call_fixture as select gen_random_uuid() sender,gen_random_uuid() recipient,gen_random_uuid() outsider,
  gen_random_uuid() job,gen_random_uuid() application,gen_random_uuid() thread,gen_random_uuid() phone;
create temporary table planned(label text primary key,mid uuid not null unique);
alter table call_fixture add column call_id uuid default gen_random_uuid();
grant select on call_fixture to authenticated, service_role;
grant select,insert on planned to authenticated;
grant select on planned to service_role;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
  select id,id::text||'@native-alert.invalid',now(),'{}' from call_fixture f
  cross join lateral (values(f.sender),(f.recipient),(f.outsider)) people(id);
update public.profiles set full_name='Mara Muster',account_type='job_provider',street='Testweg',house_number='1',city='Teststadt',
  zip='00000',lat=0,lng=0,provider_verification_status='verified',provider_verified_at=now() where id=(select sender from call_fixture);
update public.profiles set full_name='Lea Beispiel',account_type='job_seeker',birthdate=(current_date-interval '19 years')::date where id=(select recipient from call_fixture);
insert into public.jobs(id,posted_by,title,status) select job,sender,'Gartenpflege','filled' from call_fixture;
insert into public.applications(id,job_id,user_id,is_primary,queue_position,status,last_activity_at)
  select application,job,recipient,true,1,'accepted',now() from call_fixture;
insert into public.chat_direct_threads(id,person_a,person_b) select thread,least(sender,recipient),greatest(sender,recipient) from call_fixture;

create function pg_temp.login(p_id uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p_id::text,true);
$$;

set local role authenticated;
select pg_temp.login(sender) from call_fixture;
do $$
declare f call_fixture; thread uuid; nonce uuid; at timestamptz:=now()+interval '1 hour'; mid uuid;
begin
 select * into f from call_fixture;
 foreach thread in array array[f.thread,f.application] loop
   nonce:=gen_random_uuid(); mid:=public.chat_plan_call(thread,nonce,at,'video');
   assert public.chat_plan_call(thread,nonce,at,'video')=mid;
   assert (select count(*)=1 from public.chat_call_events(thread));
   assert (select outgoing and state='pending' and kind='video' and starts_at=at from public.chat_call_events(thread));
   insert into planned values(thread::text,mid);
 end loop;
 begin perform public.chat_reply_call(f.thread,(select planned.mid from planned where label=f.thread::text),'accept'); assert false;
 exception when raise_exception then null; end;
end$$;
select pg_temp.login(outsider) from call_fixture;
do $$declare f call_fixture; begin select * into f from call_fixture;
 assert not exists(select from public.chat_call_events(f.thread));
 begin perform public.chat_plan_call(f.thread,gen_random_uuid(),now()+interval '1 day','audio'); assert false;
 exception when raise_exception then null; end;
end$$;
select pg_temp.login(recipient) from call_fixture;
do $$declare f call_fixture;t uuid;begin select * into f from call_fixture;
 foreach t in array array[f.thread,f.application] loop
   perform public.chat_reply_call(t,(select planned.mid from planned where label=t::text),'accept');
   assert (select state='accepted' and not outgoing from public.chat_call_events(t));
 end loop;
end$$;
reset role;
-- Simulate actual state transitions on the same canonical call table as the legacy and RTC transports.
insert into public.chat_audio_calls(id,direct_thread_id,caller,callee,caller_device,status,rtc_kind)
 select call_id,thread,sender,recipient,phone,'ringing','audio' from call_fixture;
update public.chat_audio_calls set status='active',callee_device=gen_random_uuid(),callee_seen=now() where id=(select call_id from call_fixture);
update public.chat_audio_calls set status='ended' where id=(select call_id from call_fixture);
insert into public.chat_audio_calls(id,application_id,caller,callee,caller_device,status,created_at,rtc_kind)
 select gen_random_uuid(),application,sender,recipient,phone,'ringing',now()-interval '2 minutes','video' from call_fixture;
-- A call abandoned without a final hang-up is bounded by the last mutual activity.
insert into public.chat_audio_calls(id,direct_thread_id,caller,callee,caller_device,callee_device,status,created_at,answered_at,caller_seen,callee_seen,rtc_kind)
 select gen_random_uuid(),thread,sender,recipient,phone,gen_random_uuid(),'active',now()-interval '8 minutes',now()-interval '5 minutes',
   now()-interval '2 minutes',now()-interval '3 minutes','video' from call_fixture;
-- Repeated updates and call logs must never create a second message or a second message push.
do $$begin
 assert (select count(*)=2 from public.notifications n join planned p on p.mid::text=n.data->>'message_id' where n.user_id=(select recipient from call_fixture));
end$$;
set local role authenticated;
select pg_temp.login(recipient) from call_fixture;
do $$declare f call_fixture; begin select * into f from call_fixture;
 assert (select not outgoing and state='completed' and duration_seconds=0 from public.chat_call_events(f.thread) where event_type='call' and id=f.call_id);
 assert (select duration_seconds=120 from public.chat_call_events(f.thread) where kind='video' and event_type='call');
 assert (select not outgoing and state='missed' and kind='video' and duration_seconds is null from public.chat_call_events(f.application) where event_type='call');
 assert (select count(*)=1 from public.chat_direct_messages where thread_id=f.thread);
 assert (select count(*)=1 from public.messages where application_id=f.application);
end$$;
rollback;
