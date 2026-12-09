-- Lead data integrity: stop ₹0 / negative values and incomplete stage moves at the DB level.
-- UI checks alone were bypassable (string "0" passed, empty input became 0).

CREATE OR REPLACE FUNCTION public.enforce_lead_data_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_exempt_source boolean;
  v_value_changed boolean;
  v_status_changed boolean;
BEGIN
  -- Soft-delete / restore writes must never be blocked.
  IF TG_OP = 'UPDATE' AND NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
    RETURN NEW;
  END IF;

  IF NEW.value_in_rupees IS NULL OR NEW.value_in_rupees < 0 THEN
    RAISE EXCEPTION 'Lead value cannot be negative or empty' USING ERRCODE = '23514';
  END IF;

  -- Public website / CSV leads arrive without a value; allow them only while still 'new'.
  -- The rep must enter a real value before the lead advances.
  v_exempt_source := NEW.source IN ('website', 'csv_import') AND NEW.status = 'new';

  IF TG_OP = 'INSERT' THEN
    v_value_changed := true;
    v_status_changed := true;
  ELSE
    v_value_changed := NEW.value_in_rupees IS DISTINCT FROM OLD.value_in_rupees;
    v_status_changed := NEW.status IS DISTINCT FROM OLD.status;
  END IF;

  IF NEW.value_in_rupees = 0 AND NOT v_exempt_source THEN
    IF v_value_changed
       OR (v_status_changed AND NEW.status IN ('negotiation', 'won', 'converted')) THEN
      RAISE EXCEPTION 'Lead value must be greater than ₹0 (set the expected or actual sale value)'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  -- Open follow-up stages need a next follow-up date + time when entering the stage.
  IF v_status_changed AND NEW.status IN ('follow_up', 'negotiation')
     AND (NEW.next_follow_up_date IS NULL OR NEW.next_follow_up_time IS NULL) THEN
    RAISE EXCEPTION 'Next follow-up date and time are required for this stage'
      USING ERRCODE = '23514';
  END IF;

  -- Losing a lead needs a reason.
  IF v_status_changed AND NEW.status = 'lost'
     AND (NEW.why_lost IS NULL OR btrim(NEW.why_lost) = '') THEN
    RAISE EXCEPTION 'A reason is required when marking a lead as lost'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_leads_data_integrity ON public.leads;
CREATE TRIGGER trg_leads_data_integrity
  BEFORE INSERT OR UPDATE ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.enforce_lead_data_integrity();

-- One-time cleanup list: existing ₹0 leads per rep (not auto-fixed, only flagged).
CREATE OR REPLACE VIEW public.v_zero_value_leads
WITH (security_invoker = true) AS
SELECT l.id, l.customer_name, l.customer_phone, l.status, l.source,
       l.assigned_to, l.created_at, l.updated_at
FROM public.leads l
WHERE l.value_in_rupees = 0
  AND l.deleted_at IS NULL
  AND l.status NOT IN ('lost');

-- audit_log: the old policy compared the JWT 'role' claim ('authenticated') to 'admin',
-- so admins could not read it. Use the real role table instead.
DROP POLICY IF EXISTS audit_log_admin_select ON public.audit_log;
CREATE POLICY audit_log_admin_select ON public.audit_log
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
