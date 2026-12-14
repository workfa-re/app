-- Only future messages and declarations. Keep previous consent records, contract
-- versions, billing keys, database roles and grants intact. Activate both app
-- domains and ship clients that understand both invitation formats first.
DO $jobbridge$
DECLARE
  signature text;
  routine regprocedure;
  definition text;
  updated text;
BEGIN
  -- Use an explicit list of application-owned signatures. Preserve all unrelated
  -- function changes, including existing SECURITY DEFINER and search_path settings.
  FOREACH signature IN ARRAY ARRAY[
    'guardian_private.approve(uuid,boolean,text,text)',
    'guardian_private.submit_permission(text,uuid,text,text,text,boolean,boolean,text,text)',
    'payment_private.order_lifecycle_notice()',
    'payment_private.recipient_payout_notice(uuid,text,text,text,text,bigint)',
    'payment_private.payout_operation_notice()',
    'payment_private.membership_sync_apply(uuid,text,bigint,text,text,timestamp with time zone,timestamp with time zone,boolean,text,boolean)',
    'public.chat_meeting(text,uuid,uuid,uuid)'
  ] LOOP
    routine := pg_catalog.to_regprocedure(signature);
    IF routine IS NULL THEN
      -- The isolated demo and incremental migration fixtures install subsets.
      RAISE NOTICE 'JobBridge: routine % is not installed', signature;
      CONTINUE;
    END IF;
    definition := pg_catalog.pg_get_functiondef(routine);
    updated := pg_catalog.replace(definition, 'Nutzung von Workfare', 'Nutzung von JobBridge');
    updated := pg_catalog.replace(updated, 'Workfare Pay', 'JobBridge Pay');
    updated := pg_catalog.replace(updated, 'Zahlung für Workfare Plan prüfen', 'Zahlung für die JobBridge Mitgliedschaft prüfen');
    updated := pg_catalog.replace(updated, 'Workfare Plan', 'JobBridge Mitgliedschaft');
    updated := pg_catalog.replace(updated, 'Workfare-Anteil', 'JobBridge-Anteil');
    updated := pg_catalog.replace(updated, 'Dein Plan verlängert sich nicht mehr.', 'Deine Mitgliedschaft verlängert sich nicht mehr.');
    updated := pg_catalog.replace(updated, 'https://app.workfa.re/app-home/meeting/', 'https://my.jobbridge.app/app-home/meeting/');
    IF updated IS DISTINCT FROM definition THEN
      EXECUTE updated;
    END IF;
  END LOOP;
END
$jobbridge$;
