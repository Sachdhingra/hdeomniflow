-- Quotes: who made the sale, and the Elite card the customer opted in for.
-- Additive only: existing quotes keep a NULL salesperson and no card.
ALTER TABLE public.quotes
  ADD COLUMN IF NOT EXISTS salesperson_name text,
  ADD COLUMN IF NOT EXISTS elite_tier text,
  ADD COLUMN IF NOT EXISTS elite_fee numeric(12,2) NOT NULL DEFAULT 0;

-- A card always has a value, and no card means no value.
ALTER TABLE public.quotes DROP CONSTRAINT IF EXISTS quotes_elite_card_check;
ALTER TABLE public.quotes ADD CONSTRAINT quotes_elite_card_check CHECK (
  (elite_tier IS NULL AND elite_fee = 0)
  OR (elite_tier IS NOT NULL AND elite_tier IN ('elite', 'super_elite', 'prestige_elite') AND elite_fee > 0)
);

COMMENT ON COLUMN public.quotes.salesperson_name IS
  'Salesperson picked on the quote (may differ from created_by, the login that saved it). NULL on older quotes.';
COMMENT ON COLUMN public.quotes.elite_tier IS 'Elite card opted in for on this quote. NULL = No.';
COMMENT ON COLUMN public.quotes.elite_fee IS
  'Card price incl. GST when the quote was saved. Included in grand_total, not in subtotal or gst_total.';

-- Make the API see the new columns straight away.
NOTIFY pgrst, 'reload schema';
