-- AI phone agent (Bolna) call log.
-- One row per call, written only by the bolna-webhook edge function (service role).
-- Admins read it on the AI Calls page; each call is linked to the lead it created or updated.

ALTER TABLE public.leads DROP CONSTRAINT IF EXISTS leads_source_type_check;
ALTER TABLE public.leads ADD CONSTRAINT leads_source_type_check
  CHECK (source_type IN ('sales', 'field_agent', 'site_agent', 'walk_in', 'referral', 'feedback', 'website', 'ai_call'));

CREATE TABLE IF NOT EXISTS public.ai_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL DEFAULT 'bolna',
  execution_id text NOT NULL UNIQUE,
  agent_id text,
  status text,
  direction text,
  caller_phone text,
  called_number text,
  started_at timestamptz,
  duration_seconds integer,
  recording_url text,
  transcript text,
  summary text,
  call_type text,          -- enquiry / visit_booked / measurement_booked / callback / complaint / other
  lead_temperature text,   -- hot / warm / cold
  caller_name text,
  area text,
  products_interested text,
  budget text,
  visit_date_time text,
  customer_summary text,   -- Hinglish summary sent to the caller on WhatsApp
  staff_note text,
  extracted jsonb,
  cost numeric,
  lead_id uuid REFERENCES public.leads(id) ON DELETE SET NULL,
  processed_at timestamptz,
  whatsapp_sent_at timestamptz,
  whatsapp_error text,
  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_calls_created_at_idx ON public.ai_calls (created_at DESC);
CREATE INDEX IF NOT EXISTS ai_calls_caller_phone_idx ON public.ai_calls (caller_phone);

ALTER TABLE public.ai_calls ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read AI calls" ON public.ai_calls;
CREATE POLICY "Admins read AI calls" ON public.ai_calls
  FOR SELECT TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role));
-- No insert/update/delete policies: only the service role writes.
