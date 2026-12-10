-- Scheduled jobs are NOT managed in SQL here. Switch off 'staff-agent-tick' (the old coach
-- check-ins) with the platform's schedule tools. The chat helper and day-summary code are untouched.

-- 1. Monthly visit targets per salesperson. Visits booked are counted from deal history,
--    so the target is the only thing stored here.
CREATE TABLE IF NOT EXISTS public.visit_targets (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  month date NOT NULL CHECK (EXTRACT(DAY FROM month) = 1),
  target_visits integer NOT NULL CHECK (target_visits >= 0),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, month)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.visit_targets TO authenticated;
GRANT ALL ON public.visit_targets TO service_role;
ALTER TABLE public.visit_targets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage visit targets" ON public.visit_targets
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Staff view own visit target" ON public.visit_targets
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());
