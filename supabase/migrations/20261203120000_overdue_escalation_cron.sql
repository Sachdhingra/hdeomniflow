-- Daily overdue-lead escalation: 1 day late -> salesperson, 3 days -> admins, 7 days -> admins (reassign).
-- Internal notifications only; no customer messages. Runs 09:30 IST (04:00 UTC).
CREATE OR REPLACE FUNCTION public._invoke_overdue_escalation()
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, extensions, vault
AS $fn$
DECLARE
  v_url        text;
  v_secret     text;
  v_request_id bigint;
BEGIN
  v_url := current_setting('app.supabase_functions_url', true);
  IF COALESCE(v_url, '') = '' THEN
    v_url := 'https://cdrgbhnntonyofqkhzpm.supabase.co/functions/v1';
  END IF;

  v_secret := current_setting('app.loyalty_cron_secret', true);
  IF COALESCE(v_secret, '') = '' THEN
    SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'LOYALTY_CRON_SECRET' LIMIT 1;
  END IF;

  IF COALESCE(v_secret, '') = '' THEN
    RAISE WARNING 'overdue-escalation not dispatched: LOYALTY_CRON_SECRET is set in neither app.loyalty_cron_secret nor vault';
    RETURN NULL;
  END IF;

  SELECT net.http_post(
    url     := v_url || '/overdue-escalation',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-internal-secret', v_secret),
    body    := '{"source":"cron"}'::jsonb
  ) INTO v_request_id;
  RETURN v_request_id;
END;
$fn$;

REVOKE EXECUTE ON FUNCTION public._invoke_overdue_escalation() FROM PUBLIC, anon, authenticated;

DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'overdue-escalation-0930-ist') THEN
    PERFORM cron.unschedule('overdue-escalation-0930-ist');
  END IF;
  PERFORM cron.schedule('overdue-escalation-0930-ist', '0 4 * * *', $cron$ SELECT public._invoke_overdue_escalation(); $cron$);
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron schedule skipped: %', SQLERRM;
END;
$do$;
