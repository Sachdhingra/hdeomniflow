-- In-Omni action queue: server-side enforcement of the outcomes a rep can record.
-- Stage rules here mirror TRANSITIONS in src/lib/actionQueue.ts. Changes go through these
-- functions only, so a rep cannot jump a deal forward or hide an overdue job silently.

-- 1. Deal history can now say a change came from the coach queue.
ALTER TABLE public.lead_deal_history DROP CONSTRAINT IF EXISTS lead_deal_history_change_source_check;
ALTER TABLE public.lead_deal_history ADD CONSTRAINT lead_deal_history_change_source_check
  CHECK (change_source IN ('manual','whatsapp_yes','customer_contact','site_visit','quote','lead_status','backfill','coach'));

-- 2. Audit log of every queue action (sales outcomes and service reschedules).
CREATE TABLE IF NOT EXISTS public.coach_action_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  area text NOT NULL CHECK (area IN ('sales','service')),
  ref_id uuid NOT NULL,
  outcome text NOT NULL,
  note text,
  next_date date,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_coach_action_log_user ON public.coach_action_log(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_coach_action_log_ref ON public.coach_action_log(ref_id, created_at DESC);
GRANT SELECT ON public.coach_action_log TO authenticated;
GRANT ALL ON public.coach_action_log TO service_role;
ALTER TABLE public.coach_action_log ENABLE ROW LEVEL SECURITY;
-- Rows are written only by the SECURITY DEFINER functions below (no insert/update policy).
CREATE POLICY "Users view own action log" ON public.coach_action_log
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- 3. Record a sales outcome on a deal the caller owns (or any deal, for admins).
CREATE OR REPLACE FUNCTION public.record_deal_action(
  p_lead_id uuid,
  p_outcome text,
  p_note text DEFAULT NULL,
  p_next_date date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_lead public.leads%ROWTYPE;
  v_deal public.lead_deals%ROWTYPE;
  v_new_stage text;
  v_next_step text;
  v_next_date date;
  v_allowed boolean := false;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;

  SELECT * INTO v_lead FROM public.leads WHERE id = p_lead_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead not found'; END IF;
  IF NOT (public.has_role(v_uid, 'admin') OR v_lead.assigned_to = v_uid OR v_lead.created_by = v_uid) THEN
    RAISE EXCEPTION 'This lead is not assigned to you';
  END IF;

  SELECT * INTO v_deal FROM public.lead_deals WHERE lead_id = p_lead_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No deal exists for this lead yet'; END IF;
  IF v_deal.stage IN ('won','lost') THEN RAISE EXCEPTION 'This deal is already closed'; END IF;

  CASE p_outcome
    WHEN 'contacted' THEN
      v_allowed := v_deal.stage IN ('yes_received');
      v_new_stage := 'contacted'; v_next_step := 'Book customer visit';
    WHEN 'visit_booked' THEN
      v_allowed := v_deal.stage IN ('yes_received','contacted');
      v_new_stage := 'visit_booked'; v_next_step := 'Prepare and send quote';
    WHEN 'quote_sent' THEN
      v_allowed := v_deal.stage IN ('contacted','visit_booked');
      v_new_stage := 'quote_sent'; v_next_step := 'Follow up on quote';
    WHEN 'negotiation' THEN
      v_allowed := v_deal.stage IN ('quote_sent');
      v_new_stage := 'negotiation'; v_next_step := 'Agree final terms';
    WHEN 'won' THEN
      v_allowed := true; v_new_stage := 'won'; v_next_step := NULL;
    WHEN 'lost' THEN
      v_allowed := true; v_new_stage := 'lost'; v_next_step := NULL;
      IF length(btrim(coalesce(p_note, ''))) < 3 THEN
        RAISE EXCEPTION 'Give a short reason before marking the deal lost';
      END IF;
    WHEN 'snooze' THEN
      v_allowed := true; v_new_stage := v_deal.stage; v_next_step := v_deal.next_step;
      IF p_next_date IS NULL OR p_next_date - v_today NOT BETWEEN 1 AND 3 THEN
        RAISE EXCEPTION 'Snooze must be 1 to 3 days ahead';
      END IF;
      -- Each snooze resets the due date, so without a cap a deal could be parked forever.
      IF (SELECT count(*) FROM public.coach_action_log
          WHERE ref_id = p_lead_id AND area = 'sales' AND outcome = 'snooze'
            AND created_at > now() - interval '7 days') >= 2 THEN
        RAISE EXCEPTION 'Already snoozed twice this week. Move this deal forward or mark it lost.';
      END IF;
    ELSE
      RAISE EXCEPTION 'Unknown outcome: %', p_outcome;
  END CASE;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Cannot move a deal from % to % this way', v_deal.stage, v_new_stage;
  END IF;

  IF v_new_stage IN ('won','lost') THEN
    v_next_date := NULL;
  ELSIF p_next_date IS NOT NULL THEN
    IF p_next_date < v_today THEN RAISE EXCEPTION 'Next step date cannot be in the past'; END IF;
    v_next_date := p_next_date;
  ELSE
    v_next_date := v_today + 1;
  END IF;

  -- Tag the change so lead_deal_history shows it came from the queue.
  PERFORM set_config('app.lead_deal_change_source', 'coach', true);

  UPDATE public.lead_deals
  SET stage = v_new_stage,
      stage_started_at = CASE WHEN v_new_stage IS DISTINCT FROM v_deal.stage THEN now() ELSE stage_started_at END,
      next_step = v_next_step,
      next_step_due_date = v_next_date,
      close_reason = CASE WHEN p_outcome = 'lost' THEN btrim(p_note) ELSE close_reason END,
      owner_id = COALESCE(owner_id, v_uid),
      updated_at = now()
  WHERE id = v_deal.id;

  IF v_next_date IS NOT NULL THEN
    UPDATE public.leads SET next_follow_up_date = v_next_date WHERE id = p_lead_id;
  END IF;

  INSERT INTO public.coach_action_log (user_id, area, ref_id, outcome, note, next_date)
  VALUES (v_uid, 'sales', p_lead_id, p_outcome, NULLIF(btrim(coalesce(p_note, '')), ''), v_next_date);

  RETURN jsonb_build_object('stage', v_new_stage, 'next_step_due_date', v_next_date);
END;
$$;

-- 4. Reschedule an assigned service job that has slipped. Capped at 7 days ahead, and
--    logged so the huddle can see who keeps moving jobs.
CREATE OR REPLACE FUNCTION public.reschedule_service_job(
  p_job_id uuid,
  p_next_date date,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_job public.service_jobs%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF NOT (public.has_role(v_uid, 'admin') OR public.has_role(v_uid, 'service_head')) THEN
    RAISE EXCEPTION 'Only the service head or admin can reschedule jobs';
  END IF;

  SELECT * INTO v_job FROM public.service_jobs WHERE id = p_job_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Job not found'; END IF;
  IF v_job.status = 'completed' THEN RAISE EXCEPTION 'Job is already completed'; END IF;
  IF p_next_date IS NULL OR p_next_date - v_today NOT BETWEEN 1 AND 7 THEN
    RAISE EXCEPTION 'Reschedule to a day 1 to 7 days ahead';
  END IF;
  -- A job that has already slipped twice needs the service head to act on it, not another move.
  IF (SELECT count(*) FROM public.coach_action_log
      WHERE ref_id = p_job_id AND area = 'service' AND outcome = 'reschedule') >= 2 THEN
    RAISE EXCEPTION 'This job has already been rescheduled twice. Assign it or complete it.';
  END IF;

  UPDATE public.service_jobs SET date_to_attend = p_next_date WHERE id = p_job_id;

  INSERT INTO public.coach_action_log (user_id, area, ref_id, outcome, note, next_date)
  VALUES (v_uid, 'service', p_job_id, 'reschedule', NULLIF(btrim(coalesce(p_note, '')), ''), p_next_date);

  RETURN jsonb_build_object('date_to_attend', p_next_date);
END;
$$;

REVOKE ALL ON FUNCTION public.record_deal_action(uuid, text, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_deal_action(uuid, text, text, date) TO authenticated;
REVOKE ALL ON FUNCTION public.reschedule_service_job(uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reschedule_service_job(uuid, date, text) TO authenticated;

-- 5. Start a deal from inside Omni. Deals used to start only from a WhatsApp "yes", so
--    without that channel nothing would ever reach the queue. Idempotent per lead.
CREATE OR REPLACE FUNCTION public.open_lead_deal(p_lead_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_lead public.leads%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  SELECT * INTO v_lead FROM public.leads WHERE id = p_lead_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead not found'; END IF;
  IF NOT (public.has_role(v_uid, 'admin') OR v_lead.assigned_to = v_uid OR v_lead.created_by = v_uid) THEN
    RAISE EXCEPTION 'This lead is not assigned to you';
  END IF;
  IF EXISTS (SELECT 1 FROM public.lead_deals WHERE lead_id = p_lead_id) THEN
    RAISE EXCEPTION 'This lead is already in the pipeline';
  END IF;

  PERFORM set_config('app.lead_deal_change_source', 'coach', true);
  INSERT INTO public.lead_deals (lead_id, stage, yes_received_at, stage_started_at, owner_id, next_step, next_step_due_date)
  VALUES (p_lead_id, 'yes_received', now(), now(), COALESCE(v_lead.assigned_to, v_uid), 'Contact customer', v_today);

  INSERT INTO public.coach_action_log (user_id, area, ref_id, outcome, note, next_date)
  VALUES (v_uid, 'sales', p_lead_id, 'open_deal', NULL, v_today);

  RETURN jsonb_build_object('stage', 'yes_received', 'next_step_due_date', v_today);
END;
$$;

REVOKE ALL ON FUNCTION public.open_lead_deal(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.open_lead_deal(uuid) TO authenticated;
