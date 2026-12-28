-- psql, disposable inbox fixtures only. Installs a minimal isolated order ledger, then rolls back.
-- Run after the ops/README.md inbox test setup, before applying the report migration.
\set ON_ERROR_STOP on
begin;
create schema payment_private;
grant usage on schema payment_private to authenticated;
create table payment_private.orders(id uuid primary key, mode text, recipient_id uuid, provider_id uuid,
  job_id uuid, application_id uuid, title text, earnings_cents int, currency text, state text,
  starts_at timestamptz, updated_at timestamptz default now());
create table payment_private.configuration(mode text);
create table payment_private.live_configuration(enabled boolean);
create function payment_private.recipient_synthetic(uuid) returns boolean language sql as $$select true$$;
create function payment_private.live_identity(uuid) returns boolean language sql as $$select false$$;
insert into payment_private.configuration values ('sandbox');
\ir ../../infrastructure/database/migrations/20261228113523_jobbridge_pay_reports.sql

do $test$
declare
  recipient uuid := gen_random_uuid(); operator_id uuid := gen_random_uuid(); provider uuid := gen_random_uuid();
  job uuid := gen_random_uuid(); app uuid := gen_random_uuid(); ticket uuid;
  order_id uuid; nonce uuid; sid uuid; factor uuid; who uuid;
  result jsonb; check_result jsonb; stage text; reason text; original jsonb;
begin
  if has_function_privilege('anon','public.report_jobbridge_payment(uuid,uuid,uuid,text,text)','execute')
    or not has_function_privilege('authenticated','public.report_jobbridge_payment(uuid,uuid,uuid,text,text)','execute')
    or has_table_privilege('authenticated','public.reports','insert') then raise exception 'Unexpected privileges'; end if;
  insert into auth.users(id,email,email_confirmed_at,is_anonymous)
    select id,id::text||'@example.invalid',now(),false from unnest(array[recipient,provider,operator_id]) id;
  insert into public.profiles(id,full_name,account_type) values
    (recipient,'Test Empfänger','job_seeker'),(provider,'Test Anbieter','job_provider'),(operator_id,'Test Team','job_seeker');
  insert into public.jobs(id,posted_by,title) values(job,provider,'Garten');
  insert into public.applications(id,job_id,user_id) values(app,job,recipient);
  foreach stage in array array['paid','review_required','canceled'] loop
    insert into payment_private.orders(id,mode,recipient_id,provider_id,job_id,application_id,title,earnings_cents,currency,state,starts_at)
    values(gen_random_uuid(),'sandbox',recipient,provider,job,app,'Garten',950,'eur',stage,now());
  end loop;
  select jsonb_agg(to_jsonb(o) order by o.id) into original from payment_private.orders o;
  for order_id,stage in select id,state from payment_private.orders loop
    nonce:=gen_random_uuid();
    reason:=case stage when 'paid' then 'payment_amount' when 'canceled' then 'payment_status' else 'payment_missing' end;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',operator_id)::text,true);
    if public.report_jobbridge_payment(operator_id,order_id,nonce,reason)->>'error' is distinct from 'not_available'
      or public.get_my_payment_report(recipient,order_id)->>'error' is distinct from 'not_available' then
      raise exception 'Foreign access'; end if;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',recipient)::text,true);
    if public.get_my_payment_report(recipient,order_id)->>'status' is distinct from 'none'
      or public.report_jobbridge_payment(recipient,order_id,nonce,'fraud')->>'error' is distinct from 'invalid'
      or public.report_jobbridge_payment(recipient,order_id,nonce,'payment_other',' ')->>'error' is distinct from 'invalid'
      or public.report_jobbridge_payment(recipient,order_id,nonce,reason,repeat('ü',1001))->>'error' is distinct from 'invalid'
      then raise exception 'Invalid input accepted'; end if;
    set local role authenticated;
    result:=public.report_jobbridge_payment(recipient,order_id,nonce,reason,'Bitte prüfen');
    check_result:=public.report_jobbridge_payment(recipient,order_id,gen_random_uuid(),reason,'Zweiter Versuch');
    reset role;
    ticket:=(result->>'reportId')::uuid;
    if ticket is null or result->>'created' is distinct from 'true'
       or check_result->>'reportId' is distinct from ticket::text or check_result->>'created' is distinct from 'false'
       or public.get_my_payment_report(recipient,order_id)->>'status' is distinct from 'open'
       or result ?| array['details','history','payment','reason','reportedUser'] then raise exception 'Receipt mismatch %',result; end if;
  end loop;
  if (select count(*) from public.reports where reporter_user_id=recipient and target_type='payment')<>3
    or exists(select from public.reports where reporter_user_id=recipient and reported_user_id is not null) then
    raise exception 'Wrong target or duplicate'; end if;

  insert into ops_private.gateway(key_digest) values(encode(sha256(convert_to('fixture','UTF8')),'hex'));
  perform set_config('request.headers','{"x-jobbridge-ops-key":"fixture"}',true);
  foreach who in array array[recipient,provider,operator_id] loop
    sid:=gen_random_uuid();factor:=gen_random_uuid();
    insert into public.user_system_roles select who,id from public.system_roles where name='admin';
    insert into auth.mfa_factors(id,user_id,factor_type,status) values(factor,who,'totp','verified');
    insert into auth.sessions(id,user_id,factor_id,aal,created_at) values(sid,who,factor,'aal2',now());
    perform set_config('request.jwt.claims',jsonb_build_object('sub',who,'session_id',sid,'aal','aal1')::text,true);
    if public.staff_inbox('list','{"kind":"reports"}')->>'error' is distinct from 'denied' then raise exception 'Missing MFA';end if;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',who,'session_id',sid,'aal','aal2')::text,true);
    result:=public.staff_inbox('list','{"kind":"reports","view":"payment"}');
    check_result:=public.staff_inbox('detail',jsonb_build_object('kind','reports','id',ticket));
    if who=operator_id then
      if (result->>'active')::int is distinct from 3 or check_result#>>'{payment,earningsCents}' is distinct from '950'
        or check_result->>'details' is distinct from 'Bitte prüfen' or check_result->>'target' is distinct from 'payment'
        or check_result ?| array['messages','reportedUser','counterparty_id'] then
          raise exception 'Missing or overbroad case % / %',result,check_result; end if;
    elsif check_result->>'error' is distinct from 'denied'
      or (who=provider and result->>'active' is distinct from '0')
      or (who=recipient and ((result#>>'{items,0,receipt}') is distinct from 'true' or (result#>'{items,0}') ? 'id')) then
        raise exception 'Recusal mismatch % / %',result,check_result; end if;
  end loop;
  result:=public.staff_inbox('resolved',jsonb_build_object('kind','reports','id',ticket,'status','open','revision',0,'note','Geprüft im Test'));
  if (select status from public.reports where id=ticket)<>'resolved' then raise exception 'No staff decision %',result; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',recipient)::text,true);
  select target_id into order_id from public.reports where id=ticket;
  if public.report_jobbridge_payment(recipient,order_id,nonce,reason)->>'status' is distinct from 'closed'
     or public.get_my_payment_report(recipient,order_id)->>'status' is distinct from 'closed' then
     raise exception 'Retried closed report';end if;
  if original is distinct from (select jsonb_agg(to_jsonb(o) order by o.id) from payment_private.orders o)
    then raise exception 'Ledger changed'; end if;
  update payment_private.configuration set mode='live';
  if public.get_my_payment_report(recipient,order_id)->>'error' is distinct from 'not_available' then
    raise exception 'Mixed modes'; end if;
  raise notice 'PASS paid, review, canceled, duplicates, owner, mode, MFA, recusal, admin list/detail, resolution, immutable ledger';
end $test$;
rollback;
