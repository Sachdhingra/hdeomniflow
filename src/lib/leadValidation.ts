// Shared lead validation. Mirrors the DB trigger enforce_lead_data_integrity.

/** Parse a ₹ input. Returns a positive integer or null if empty / zero / negative / not a number. */
export function parseLeadValue(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const n = typeof raw === "number" ? raw : Number(String(raw).replace(/,/g, "").trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n);
}

export const LEAD_VALUE_ERROR = "Enter a lead value greater than ₹0";

/** Turn a Postgres trigger error into a readable message (or return the original). */
export function friendlyLeadError(err: unknown): string {
  const msg = (err as { message?: string })?.message ?? String(err);
  if (/Lead value/i.test(msg)) return msg;
  if (/follow-up date and time/i.test(msg)) return "Set a next follow-up date and time first";
  if (/reason is required/i.test(msg)) return "Please add a reason for losing this lead";
  return msg;
}
