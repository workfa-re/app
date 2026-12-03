-- Run with psql -v ON_ERROR_STOP=1 against a disposable migrated database.
-- The local worker RPCs are exercised using synthetic tokens. No request goes to Apple.
begin;
set local plpgsql.check_asserts=on;
create temporary table alert_fixture as select gen_random_uuid() sender,gen_random_uuid() recipient,gen_random_uuid() outsider,
  gen_random_uuid() job,gen_random_uuid() application,gen_random_uuid() thread,gen_random_uuid() phone;
create temporary table alert_messages(label text primary key,mid uuid not null unique);
grant select on alert_fixture to authenticated, service_role;
grant select,insert on alert_messages to authenticated;
grant select on alert_messages to service_role;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
  select id,id::text||'@native-alert.invalid',now(),'{}' from alert_fixture f
  cross join lateral (values(f.sender),(f.recipient),(f.outsider)) people(id);
update public.profiles set full_name='Mara Muster',account_type='job_provider',street='Testweg',house_number='1',city='Teststadt',
  zip='00000',lat=0,lng=0,provider_verification_status='verified',provider_verified_at=now() where id=(select sender from alert_fixture);
update public.profiles set full_name='Lea Beispiel',account_type='job_seeker',birthdate=(current_date-interval '19 years')::date where id=(select recipient from alert_fixture);
insert into public.jobs(id,posted_by,title,status) select job,sender,'Gartenpflege','filled' from alert_fixture;
insert into public.applications(id,job_id,user_id,is_primary,queue_position,status,last_activity_at)
  select application,job,recipient,true,1,'accepted',now() from alert_fixture;
insert into public.chat_direct_threads(id,person_a,person_b) select thread,least(sender,recipient),greatest(sender,recipient) from alert_fixture;

create function pg_temp.alert_login(p_id uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p_id::text,true);
$$;
-- Make only this fixture's queued target due, avoiding a wall-clock wait.
create function pg_temp.alert_due(p_label text) returns uuid language sql security definer set search_path='' as $$
  update notification_private.apns_targets t set available_at=now()-interval '1 second'
    from notification_private.deliveries d join public.notifications n on n.id=d.notification_id
    join pg_temp.alert_messages m on m.mid::text=n.data->>'message_id'
    where d.id=t.delivery_id and m.label=p_label and t.status='ready' returning t.id;
$$;
-- Runs as service_role, not as the database owner.
create function pg_temp.alert_dispatch(p_label text,p_outcome text default 'sent', p_digest text default null, p_invalidated_at timestamptz default null) returns jsonb language plpgsql as $$
declare target uuid; claimed record; one record;
begin
  target:=pg_temp.alert_due(p_label);
  assert target is not null,'Missing queued target: '||p_label;
  assert not exists(select from public.chat_push_claim(array['production'])),'Sandbox token claimed for production';
  select * into strict claimed from public.chat_push_claim(array['sandbox']) where target_id=target;
  assert not exists(select from public.chat_push_target(target,gen_random_uuid())),'Wrong lease resolved';
  assert not exists(select from public.chat_push_claim(array['sandbox']) where target_id=target),'Lease claimed twice';
  select * into one from public.chat_push_target(target,claimed.lease_id);
  if not found then return null;end if;
  assert one.token=repeat('a1',32) and one.environment='sandbox','Wrong destination';
  assert not exists(select from public.chat_push_target(target,claimed.lease_id)),'Dispatched twice';
  perform public.chat_push_finish(target,claimed.lease_id,p_outcome,p_digest,p_invalidated_at);
  return one.payload;
end $$;

do $$ declare role_name text; signature text; begin
  foreach role_name in array array['anon','authenticated'] loop
    foreach signature in array array['public.chat_push_claim(text[])','public.chat_push_target(uuid,uuid)','public.chat_push_finish(uuid,uuid,text,text,timestamptz)',
      'notification_private.apns_payload(public.notifications,text)'] loop
      assert not has_function_privilege(role_name,signature,'execute'),role_name||' can execute '||signature;
    end loop;
    assert not has_table_privilege(role_name,'notification_private.apns_devices','SELECT');
    assert not has_table_privilege(role_name,'notification_private.apns_targets','UPDATE');
  end loop;
  assert has_function_privilege('service_role','public.chat_push_claim(text[])','execute');
  assert not has_function_privilege('anon','public.chat_push_set_preferences(boolean,uuid)','execute');
  assert not has_function_privilege('anon','public.chat_push_register(uuid,text,text,uuid,text)','execute');
end $$;

set local role authenticated;
do $$ declare f record; denied boolean:=false; label text; begin
  select * into f from alert_fixture;
  perform pg_temp.alert_login(f.recipient);
  assert public.chat_push_preferences()='{"enabled":false,"preview":"private"}'::jsonb;
  perform public.chat_push_register(f.phone,repeat('a1',32),'sandbox',f.recipient);
  begin perform public.chat_push_register(f.phone,repeat('b2',32),'sandbox',f.sender);
  exception when raise_exception then denied:=true;end;
  assert denied,'Token registered for a different owner';
  perform public.chat_push_set_preferences(true,f.sender);
  perform public.chat_push_set_preview('full',f.sender);
  assert public.chat_push_preferences()='{"enabled":false,"preview":"private"}'::jsonb,'Stale owner preferences mutated';
  perform pg_temp.alert_login(f.sender);
  insert into alert_messages values('no_opt_in',(public.chat_direct_send(f.thread,gen_random_uuid(),'Noch keine Freigabe')#>>'{message,id}')::uuid);
  perform pg_temp.alert_login(f.recipient);
  perform public.chat_push_set_preferences(true,f.recipient);
  perform pg_temp.alert_login(f.outsider);
  denied:=false;
  begin perform public.chat_push_set_thread_muted(f.thread,'direct',true,f.outsider);
  exception when raise_exception then denied:=true;end;
  assert denied,'Unrelated account muted a conversation';
  perform pg_temp.alert_login(f.sender);
  foreach label in array array['private','sender','retry','deleted','muted','blocked','read','old_410','other_digest','current_410'] loop
    insert into alert_messages values(label,(public.chat_direct_send(f.thread,gen_random_uuid(),'Vertraulich '||label)#>>'{message,id}')::uuid);
  end loop;
  insert into alert_messages values('photo',(public.chat_direct_send(f.thread,gen_random_uuid(),null,'/9j/4AAQ/9k=')#>>'{message,id}')::uuid);
  insert into alert_messages values('job',(public.send_application_message(f.application,'Vertraulicher Einsatzort',gen_random_uuid())#>>'{message,id}')::uuid);
  insert into alert_messages values('job_closed',(public.send_application_message(f.application,'Schicht geschlossen',gen_random_uuid())#>>'{message,id}')::uuid);
end $$;
reset role;

do $$ begin
  assert pg_temp.alert_due('no_opt_in') is null,'Queued despite missing opt-in';
  assert not exists(select from alert_messages m join public.notifications n on n.data->>'message_id'=m.mid::text
    where n.user_id<>(select recipient from alert_fixture)),'Notification created for wrong recipient';
end $$;

set local role service_role;
do $$ declare f record; alert jsonb; begin
  select * into f from alert_fixture;
  alert:=pg_temp.alert_dispatch('private');
  assert alert#>>'{aps,alert,title}'='JobBridge' and alert#>>'{aps,alert,body}'='Du hast eine neue Nachricht.';
  assert (alert->>'recipient')::uuid=f.recipient and (alert->>'conversation_id')::uuid=f.thread
    and alert->>'conversation_kind'='direct' and alert->>'notification_id' is not null
    and (alert->>'message_id')::uuid=(select mid from alert_messages where label='private');
  assert alert::text not like '%Vertraulich%' and alert::text not like '%Mara Muster%','Private preview leaked detail';
end $$;
reset role;

set local role authenticated;
select pg_temp.alert_login(recipient) from alert_fixture;
select public.chat_push_set_preview('sender',recipient) from alert_fixture;
reset role;
set local role service_role;
do $$ declare alert jsonb; begin
  alert:=pg_temp.alert_dispatch('sender');
  assert alert#>>'{aps,alert,title}'='Mara Muster' and alert#>>'{aps,alert,body}'='Du hast eine neue Nachricht.';
  assert alert::text not like '%Vertraulich%','Sender-only preview leaked message';
end $$;
reset role;

set local role authenticated;
select pg_temp.alert_login(recipient) from alert_fixture;
select public.chat_push_set_preview('full',recipient) from alert_fixture;
reset role;
set local role service_role;
do $$ declare f record; alert jsonb; begin
  select * into f from alert_fixture;
  alert:=pg_temp.alert_dispatch('photo');
  assert alert#>>'{aps,alert,body}'='Foto' and alert::text not like '%/9j/%','Photo preview contains data';
  alert:=pg_temp.alert_dispatch('job');
  assert alert#>>'{aps,alert,body}'='Vertraulicher Einsatzort' and alert->>'conversation_kind'='job'
    and (alert->>'conversation_id')::uuid=f.application;
  alert:=pg_temp.alert_dispatch('retry','retry');
  assert alert#>>'{aps,alert,body}'='Vertraulich retry';
  assert not exists(select from public.chat_push_claim(array['sandbox'])),'Retry ignored backoff';
end $$;
reset role;
set local role authenticated;
select pg_temp.alert_login(recipient) from alert_fixture;
select public.chat_push_set_preview('private',recipient) from alert_fixture;
select public.chat_push_set_thread_muted(thread,'direct',true,recipient) from alert_fixture;
reset role;
set local role service_role;
do $$ begin assert pg_temp.alert_dispatch('muted') is null,'Delivered a muted message';end $$;
reset role;
set local role authenticated;
select pg_temp.alert_login(recipient) from alert_fixture;
select public.chat_push_set_thread_muted(thread,'direct',false,recipient) from alert_fixture;
reset role;
set local role service_role;
do $$ declare alert jsonb; begin
  alert:=pg_temp.alert_dispatch('retry');
  assert alert#>>'{aps,alert,title}'='JobBridge' and alert::text not like '%Vertraulich%','Retry reused a stale full preview';
end $$;
reset role;
set local role authenticated;
select pg_temp.alert_login(sender) from alert_fixture;
select public.chat_direct_delete(mid) is not null from alert_messages where label='deleted';
select public.chat_direct_block(thread,true) from alert_fixture;
reset role;
set local role service_role;
do $$ begin assert pg_temp.alert_dispatch('blocked') is null,'Delivered in blocked chat';end $$;
reset role;
set local role authenticated;
select pg_temp.alert_login(sender) from alert_fixture;
select public.chat_direct_block(thread,false) from alert_fixture;
reset role;
set local role service_role;
do $$ begin assert pg_temp.alert_dispatch('deleted') is null,'Delivered deleted content';end $$;
reset role;
update public.applications set conversation_state='closed' where id=(select application from alert_fixture);
set local role service_role;
do $$ begin assert pg_temp.alert_dispatch('job_closed') is null,'Delivered in closed job';end $$;
reset role;
set local role service_role;
do $$ declare digest text:=encode(sha256(convert_to(repeat('a1',32),'UTF8')),'hex'); begin
  assert pg_temp.alert_dispatch('old_410','expired',digest,now()-interval '2 hours') is not null;
  assert pg_temp.alert_dispatch('other_digest','expired',repeat('0',64),now()) is not null;
  assert pg_temp.alert_dispatch('current_410','expired',digest,now()) is not null;
end $$;
reset role;
do $$ begin
  assert exists(select from notification_private.channel_endpoints e join notification_private.apns_devices i on i.endpoint_id=e.id
    where i.token=repeat('a1',32) and e.revoked_at is not null),'Valid 410 failed to revoke device';
end $$;
set local role authenticated;
select pg_temp.alert_login(recipient) from alert_fixture;
select public.chat_push_register(phone,repeat('a1',32),'sandbox',recipient) from alert_fixture;
select public.chat_direct_mark_read(thread) is not null from alert_fixture;
reset role;
set local role service_role;
do $$ begin assert pg_temp.alert_dispatch('read') is null,'Delivered a message read on another client';end $$;
reset role;
set local role authenticated;
select pg_temp.alert_login(sender) from alert_fixture;
insert into alert_messages select 'pending_opt_out',(public.chat_direct_send(thread,gen_random_uuid(),'Widerruf')#>>'{message,id}')::uuid from alert_fixture;
select pg_temp.alert_login(recipient) from alert_fixture;
select public.chat_push_set_preferences(false,recipient) from alert_fixture;
reset role;
set local role service_role;
do $$ begin assert pg_temp.alert_dispatch('pending_opt_out') is null,'Delivered after opt-out';end $$;
reset role;
set local role authenticated;
select pg_temp.alert_login(recipient) from alert_fixture;
select public.chat_push_set_preferences(true,recipient) from alert_fixture;
select pg_temp.alert_login(sender) from alert_fixture;
insert into alert_messages select 'previous_account',(public.chat_direct_send(thread,gen_random_uuid(),'Vor Kontowechsel')#>>'{message,id}')::uuid from alert_fixture;
select pg_temp.alert_login(outsider) from alert_fixture;
select public.chat_push_register(phone,repeat('b2',32),'sandbox',outsider) from alert_fixture;
reset role;
do $$ begin
  assert exists(select from notification_private.apns_devices i join notification_private.channel_endpoints e on e.id=i.endpoint_id cross join alert_fixture f
    where i.token=repeat('a1',32) and e.user_id=f.recipient),'Installation ID alone replaced another account endpoint';
end $$;
set local role authenticated;
select pg_temp.alert_login(outsider) from alert_fixture;
select public.chat_push_register(phone,repeat('c3',32),'sandbox',outsider,repeat('a1',32)) from alert_fixture;
reset role;
do $$ begin
  assert pg_temp.alert_due('previous_account') is null,'Queue followed device into another account';
  assert (select count(*)=1 and bool_and(e.user_id=f.outsider)
    from notification_private.apns_devices i join notification_private.channel_endpoints e on e.id=i.endpoint_id cross join alert_fixture f
    where i.token in(repeat('a1',32),repeat('b2',32),repeat('c3',32)));
  assert not exists(select from public.notifications n join alert_messages m on m.mid::text=n.data->>'message_id'
    where m.label='deleted' and (n.read_at is null or n.in_app_visible)),'Deleted message still appears in feed';
end $$;
rollback;
