import { ELITE_TIERS, TIER_META, checkTierEligibility, type EliteTier } from "@/lib/eliteTiers";

/** Names offered in the quote's Salesperson dropdown. */
export const QUOTE_SALESPEOPLE = ["Nisha", "Saurabh", "Shivam", "Amit", "Reena", "Sachin"] as const;

export type QuoteEliteTier = Exclude<EliteTier, "silver">;

/** Cards that can be sold on a quote (Silver is free, so it isn't one of them). */
export const QUOTE_ELITE_CARDS = ELITE_TIERS.filter((t) => t.fee > 0);

export interface QuoteSales {
  salesperson: string;
  /** Elite card opted in for; null = No. */
  eliteTier: QuoteEliteTier | null;
  /** Card price incl. GST, kept as it was when the card was picked. */
  eliteFee: number;
}

/** What the card adds to the quote total. */
export const eliteCharge = (m: Pick<QuoteSales, "eliteTier" | "eliteFee">) =>
  m.eliteTier ? Number(m.eliteFee) || 0 : 0;

export const eliteCardLabel = (tier: QuoteEliteTier) => `${TIER_META[tier].label} card`;

/** Why the quote can't be saved or sent out yet, or null when it can. */
export function quoteSalesProblem(m: QuoteSales, productTotal: number): string | null {
  if (!m.salesperson) return "Select the salesperson's name first";
  return m.eliteTier ? checkTierEligibility(m.eliteTier, { purchaseValue: productTotal })?.replace("this lead", "this quote") ?? null : null;
}

export const NO_SALESPERSON = "none";

/** Saved Quotes filter: "all", NO_SALESPERSON (older quotes), or a name. */
export const matchesSalesperson = (name: string | null | undefined, filter: string) =>
  filter === "all" || (filter === NO_SALESPERSON ? !name : name === filter);
