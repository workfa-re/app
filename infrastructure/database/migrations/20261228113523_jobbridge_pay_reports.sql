-- A payment report is a support case. Never initiate a dispute, refund, chat or payment operation.
set local lock_timeout = '3s';

alter table public.reports drop constraint reports_target_type_check,
  add constraint reports_target_type_check check (
    target_type in ('job','user','conversation','message','reopen_request','payment')
  );

-- Keep the target, snapshot and reporter authoritative. The caller supplies only the
-- displayed owner for stale-session detection, the order id, the issue and a retry key.
create function payment_private.payment_report(
  p_owner_id uuid, p_payment_id uuid, p_submit boolean, p_request_id uuid, p_reason text, p_details text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  entry record;
  receipt record;
  description text := nullif(btrim(p_details,E' \n\r\t'),'');
  denied constant jsonb := '{"ok":false,"error":"not_available"}';
  invalid constant jsonb := '{"ok":false,"error":"invalid"}';
  created boolean := false;
begin
  if actor is null or actor is distinct from p_owner_id or p_payment_id is null then return denied; end if;
  if p_submit is null or (p_submit and (
    p_request_id is null or p_reason is null or p_reason not in
      ('payment_amount','payment_missing','payment_status','payment_unknown','payment_other')
    or char_length(coalesce(description,'')) > 1000
    or (p_reason='payment_other' and description is null)
  )) then return invalid; end if;

  -- Same account, role and environment boundaries as recipient_earnings_summary.
  select o.id,o.title,o.mode,o.state,o.provider_id,o.job_id,o.application_id,o.earnings_cents,
         o.currency,o.starts_at,o.updated_at
    into entry from payment_private.orders o
    join public.profiles p on p.id=o.recipient_id and p.account_type='job_seeker'
    join payment_private.configuration c on c.mode=o.mode
    where o.id=p_payment_id and o.recipient_id=actor and o.currency='eur'
      and ((o.mode in ('sandbox','local_simulation') and payment_private.recipient_synthetic(actor))
        or (o.mode='live' and payment_private.live_identity(actor)
          and exists(select from payment_private.live_configuration where enabled)));
  if not found then return denied; end if;

  if p_submit then
    perform pg_advisory_xact_lock(hashtextextended('payment-report:'||actor::text||':'||entry.id::text,0));
  end if;
  select id,created_at,status into receipt from public.reports r
   where r.reporter_user_id=actor and r.target_type='payment' and r.target_id=entry.id
     and (not p_submit or r.status in ('open','reviewing') or r.evidence_snapshot->>'request_id'=p_request_id::text)
   order by (r.status in ('open','reviewing')) desc, r.created_at desc,r.id desc limit 1;

  if not found then
    if not p_submit then
      return jsonb_build_object('ok',true,'paymentId',entry.id,'ownerId',actor,'status','none');
    end if;
    insert into public.reports(
      reporter_user_id,target_type,target_id,application_id,reason_code,details,status,
      evidence_snapshot,evidence_captured_at
    ) values (
      actor,'payment',entry.id,entry.application_id,p_reason,description,'open',
      jsonb_build_object('version',1,'request_id',p_request_id,'job_title',entry.title,'job_id',entry.job_id,
        'counterparty_id',entry.provider_id,'payment',jsonb_build_object(
          'state',entry.state,'earningsCents',entry.earnings_cents,'currency',entry.currency,
          'mode',entry.mode,'startsAt',entry.starts_at,'updatedAt',entry.updated_at)),
      statement_timestamp()
    ) returning id,created_at,status into receipt;
    created := true;
  end if;

  -- No operator identity, staff notes, payment credentials, or internal moderation decision.
  return jsonb_build_object('ok',true,'paymentId',entry.id,'ownerId',actor,'reportId',receipt.id,
    'createdAt',receipt.created_at,'created',created,
    'status',case when receipt.status in ('open','reviewing') then 'open' else 'closed' end);
end $$;

create function public.get_my_payment_report(p_owner_id uuid,p_payment_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select payment_private.payment_report(p_owner_id,p_payment_id,false,null,null,null);
$$;
create function public.report_jobbridge_payment(
  p_owner_id uuid,p_payment_id uuid,p_request_id uuid,p_reason text,p_details text default null
) returns jsonb language sql security invoker set search_path = '' as $$
  select payment_private.payment_report(p_owner_id,p_payment_id,true,p_request_id,p_reason,p_details);
$$;
revoke all on function payment_private.payment_report(uuid,uuid,boolean,uuid,text,text),
  public.get_my_payment_report(uuid,uuid),public.report_jobbridge_payment(uuid,uuid,uuid,text,text)
  from public,anon,authenticated,service_role;
grant execute on function payment_private.payment_report(uuid,uuid,boolean,uuid,text,text),
  public.get_my_payment_report(uuid,uuid),public.report_jobbridge_payment(uuid,uuid,uuid,text,text)
  to authenticated;

-- Patch only the established, role- and MFA-checked inbox from 20261216160046.
-- Refuse deployment on a different revision. Never mark a person as reported.
do $patch$
declare
  definition text;
  source_digest text;
begin
  select pg_get_functiondef(oid),md5(prosrc) into definition,source_digest
  from pg_proc where oid='ops_private.inbox(text,jsonb)'::regprocedure;
  if source_digest is distinct from '50cc05b8b45925078ab77665470498e0' then
    raise exception 'Unexpected staff inbox revision. Rebase the payment integration first.';
  end if;
  definition:=replace(definition,
    $old$'user','message','conversation','job','reopen_request') then return invalid$old$,
    $new$'user','message','conversation','job','reopen_request','payment') then return invalid$new$);
  definition:=replace(definition,
    $old$and r.reported_user_id is distinct from me$old$,
    $new$and r.reported_user_id is distinct from me
          and (r.target_type<>'payment' or r.evidence_snapshot->>'counterparty_id' is distinct from me::text)$new$);
  definition:=replace(definition,
    $old$or (report.target_type='user' and report.target_id=me)$old$,
    $new$or (report.target_type='payment' and report.evidence_snapshot->>'counterparty_id'=me::text)
      or (report.target_type='user' and report.target_id=me)$new$);
  definition:=replace(definition,
    $old$result:=ops_private.report_context(report, context_page,
        least(now(), (p_payload->>'cutoff')::timestamptz));$old$,
    $new$if report.target_type='payment' then
        result:=jsonb_build_object('target','payment','reason',report.reason_code,'targetId',report.target_id,
          'created_at',report.created_at,'captured',report.evidence_captured_at,'details',report.details,
          'application',report.application_id,'reporterUser',report.reporter_user_id,
          'reporterName',(select nullif(btrim(full_name),'') from public.profiles where id=report.reporter_user_id),
          'label',report.evidence_snapshot->>'job_title','job',report.evidence_snapshot->>'job_id',
          'payment',report.evidence_snapshot->'payment');
      else
        result:=ops_private.report_context(report, context_page,
          least(now(), (p_payload->>'cutoff')::timestamptz));
      end if;$new$);
  if strpos(definition,$s$'reopen_request','payment') then return invalid$s$)=0
    or strpos(definition,$s$r.evidence_snapshot->>'counterparty_id'$s$)=0
    or strpos(definition,$s$report.evidence_snapshot->>'counterparty_id'$s$)=0
    or strpos(definition,$s$report.evidence_snapshot->'payment'$s$)=0 then
    raise exception 'Incomplete staff inbox patch';
  end if;
  execute definition;
end $patch$;
notify pgrst,'reload schema';
