import { useId } from "react";
import { Star } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { tierOptionDisabled } from "@/lib/eliteTiers";
import {
  QUOTE_ELITE_CARDS,
  QUOTE_SALESPEOPLE,
  quoteSalesProblem,
  type QuoteEliteTier,
  type QuoteSales,
} from "@/lib/quoteSales";

interface Props {
  value: QuoteSales;
  onChange: (patch: Partial<QuoteSales>) => void;
  /** Products' total incl. GST: Prestige Elite needs a minimum purchase. */
  productTotal: number;
  /** One row (wide panel) or stacked. */
  row: boolean;
  /** Show what is missing (after a save was tried). */
  showProblem: boolean;
}

/** Every quote: who is selling, and whether the customer takes an Elite card. */
const QuoteSalesFields = ({ value, onChange, productTotal, row, showProblem }: Props) => {
  const id = useId();
  const problem = quoteSalesProblem(value, productTotal);
  const missingName = showProblem && !value.salesperson;
  // A name since taken off the list still shows on the quotes that have it.
  const names: string[] = [...QUOTE_SALESPEOPLE];
  if (value.salesperson && !names.includes(value.salesperson)) names.push(value.salesperson);

  const pick = (tier: QuoteEliteTier) =>
    onChange({ eliteTier: tier, eliteFee: QUOTE_ELITE_CARDS.find((c) => c.value === tier)?.fee ?? 0 });

  return (
    <div className="space-y-2 rounded-lg border bg-card p-2">
      <div className={cn("flex gap-3", row ? "items-start" : "flex-col")}>
        <div className={cn("space-y-1", row && "w-56 shrink-0")}>
          <label htmlFor={`${id}-name`} className="flex h-4 items-center text-xs font-medium">
            Salesperson (required)
          </label>
          <Select value={value.salesperson} onValueChange={(salesperson) => onChange({ salesperson })}>
            <SelectTrigger
              id={`${id}-name`}
              aria-invalid={missingName}
              className={cn("h-10 text-sm", missingName && "border-destructive")}
            >
              <SelectValue placeholder="Select your name" />
            </SelectTrigger>
            <SelectContent>
              {names.map((n) => (
                <SelectItem key={n} value={n}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className={cn("space-y-1", row && "w-36 shrink-0")}>
          <span id={`${id}-elite`} className="flex h-4 items-center gap-1 text-xs font-medium">
            <Star className="h-3.5 w-3.5 text-amber-700" /> Elite card opt-in
          </span>
          <div role="group" aria-labelledby={`${id}-elite`} className="grid h-10 grid-cols-2 gap-1 rounded-md border p-1">
            {[true, false].map((yes) => {
              const active = yes === !!value.eliteTier;
              return (
                <button
                  key={String(yes)}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    if (active) return;
                    if (yes) pick("elite");
                    else onChange({ eliteTier: null, eliteFee: 0 });
                  }}
                  className={cn(
                    "rounded text-xs font-medium transition-colors",
                    active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
                  )}
                >
                  {yes ? "Yes" : "No"}
                </button>
              );
            })}
          </div>
        </div>

        {value.eliteTier && (
          <div className="min-w-0 flex-1 space-y-1">
            <span id={`${id}-card`} className="flex h-4 items-center text-xs font-medium">
              Card value
            </span>
            <div role="group" aria-labelledby={`${id}-card`} className="grid grid-cols-3 gap-1">
              {QUOTE_ELITE_CARDS.map((c) => {
                const active = value.eliteTier === c.value;
                const disabled = !active && tierOptionDisabled(c.value, productTotal);
                return (
                  <button
                    key={c.value}
                    type="button"
                    aria-pressed={active}
                    disabled={disabled}
                    title={c.description}
                    onClick={() => pick(c.value as QuoteEliteTier)}
                    className={cn(
                      "flex h-10 flex-col items-center justify-center rounded-md border leading-tight transition-colors",
                      active ? "border-amber-600 bg-amber-100 text-amber-900" : "hover:bg-muted",
                      disabled && "cursor-not-allowed opacity-50 hover:bg-transparent",
                    )}
                  >
                    <span className="text-xs font-semibold">₹{c.fee.toLocaleString("en-IN")}</span>
                    <span className="whitespace-nowrap text-[10px]">{c.label}</span>
                  </button>
                );
              })}
            </div>
            {tierOptionDisabled("prestige_elite", productTotal) && value.eliteTier !== "prestige_elite" && (
              <p className="text-[11px] text-muted-foreground">Prestige Elite needs a purchase of ₹2,00,000 or more.</p>
            )}
          </div>
        )}
      </div>
      {problem && (showProblem || value.salesperson) && (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
};

export default QuoteSalesFields;
