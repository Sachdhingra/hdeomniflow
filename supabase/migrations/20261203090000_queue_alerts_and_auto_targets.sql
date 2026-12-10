-- Queue alerts (OneSignal) and automatic visit targets.

-- 1. Dedupe log: one row per item, recipient and day (or month, for visit-target alerts).
CREATE TABLE IF NOT EXISTS public.queue_alert_log (
  item_key text NOT NULL,
  recipient text NOT NULL,
  sent_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (item_key, recipient, sent_on)
);
GRANT ALL ON public.queue_alert_log TO service_role;
-- RLS on with no policies: only the service role (edge function) reads or writes it.
ALTER TABLE public.queue_alert_log ENABLE ROW LEVEL SECURITY;

-- 2. Visit targets record whether they were set by the formula or by an admin.
ALTER TABLE public.visit_targets
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual' CHECK (source IN ('auto','manual'));

-- 3. The automatic target: 30% of the leads assigned in the IST month (rounded up), never
--    below 2. Mirrors autoTargetFor in supabase/functions/_shared/visit-targets.ts.
--    Manual rows are never overwritten.
CREATE OR REPLACE FUNCTION public._recalc_visit_target(p_user uuid, p_month date)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_start timestamptz := (p_month::timestamp AT TIME ZONE 'Asia/Kolkata');
  v_end timestamptz := ((p_month + interval '1 month')::timestamp AT TIME ZONE 'Asia/Kolkata');
  v_assigned integer;
  v_target integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_user AND role = 'sales') THEN
    RETURN NULL;
  END IF;
  SELECT count(*) INTO v_assigned
  FROM public.leads
  WHERE assigned_to = p_user AND deleted_at IS NULL AND created_at >= v_start AND created_at < v_end;

  v_target := GREATEST(2, CEIL((v_assigned * 3)::numeric / 10)::integer);

  INSERT INTO public.visit_targets (user_id, month, target_visits, source, updated_at)
  VALUES (p_user, p_month, v_target, 'auto', now())
  ON CONFLICT (user_id, month) DO UPDATE
    SET target_visits = EXCLUDED.target_visits, updated_at = now()
    WHERE public.visit_targets.source = 'auto';
  RETURN v_target;
END;
$$;

-- Public entry point (admin, or the rep for their own target). Lead triggers use the internal
-- function directly, so a rep can assign a lead to a colleague without a permission error.
CREATE OR REPLACE FUNCTION public.recalc_visit_target_for(p_user uuid, p_month date)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND auth.uid() <> p_user AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  RETURN public._recalc_visit_target(p_user, date_trunc('month', p_month)::date);
END;
$$;

-- All salespeople, for the current month (cron).
CREATE OR REPLACE FUNCTION public.recalc_visit_targets(p_month date DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_month date := COALESCE(p_month, date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date);
  r record;
  n integer := 0;
BEGIN
  FOR r IN SELECT user_id FROM public.user_roles WHERE role = 'sales' LOOP
    PERFORM public._recalc_visit_target(r.user_id, v_month);
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$$;

-- 4. Keep targets in step with lead entries: when a lead is added, reassigned or removed,
--    refresh the target for the people and months it touches.
CREATE OR REPLACE FUNCTION public.trg_refresh_visit_target()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.assigned_to IS NOT NULL
     AND (OLD.assigned_to IS DISTINCT FROM NEW.assigned_to OR OLD.deleted_at IS DISTINCT FROM NEW.deleted_at) THEN
    PERFORM public._recalc_visit_target(OLD.assigned_to,
      date_trunc('month', COALESCE(OLD.created_at, now()) AT TIME ZONE 'Asia/Kolkata')::date);
  END IF;
  IF NEW.assigned_to IS NOT NULL THEN
    PERFORM public._recalc_visit_target(NEW.assigned_to,
      date_trunc('month', COALESCE(NEW.created_at, now()) AT TIME ZONE 'Asia/Kolkata')::date);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_refresh_visit_target ON public.leads;
CREATE TRIGGER trg_refresh_visit_target
  AFTER INSERT OR UPDATE OF assigned_to, deleted_at, created_at ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.trg_refresh_visit_target();

REVOKE ALL ON FUNCTION public._recalc_visit_target(uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.recalc_visit_targets(date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.recalc_visit_target_for(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recalc_visit_target_for(uuid, date) TO authenticated;

-- 5. Schedule (created with the platform's schedule tools, not in SQL):
--    name:     queue-alerts-work-hours
--    cron:     0,30 4-13 * * *   (every 30 min, 9:30 am to 7 pm IST)
--    request:  POST {project}/functions/v1/queue-alerts, header x-internal-secret = LOYALTY_CRON_SECRET
--    queue-alerts also refreshes visit targets at the start of each run, so no separate daily job is needed.

-- Backfill this month's automatic targets for every salesperson.
SELECT public.recalc_visit_targets();
