// Visit targets: how many site visits a salesperson should book each month, and how
// the booked visits (and quotes) are counted. Months follow IST, like the rest of Omni.
// The automatic target mirrors public.recalc_visit_target_for in SQL: 30% of the leads
// assigned in the month (rounded up), never below 2. Integer arithmetic keeps the two equal.
export const AUTO_TARGET_MIN = 2;
export const autoTargetFor = (leadsAssigned: number): number =>
  Math.max(AUTO_TARGET_MIN, Math.ceil((Math.max(0, leadsAssigned) * 3) / 10));
import { istDateString, istMidnightMs } from "./coach-metrics.ts";

export interface VisitTargetRow {
  user_id: string;
  target_visits: number;
}

// A deal-history row where the stage changed to visit_booked or quote_sent.
export interface VisitEvent {
  changed_by_id: string | null;
  new_stage: string;
  changed_at: string;
}

export interface VisitProgressRow {
  user_id: string;
  target: number;
  booked: number;
  quotes: number;
  pct: number;
}

// "YYYY-MM-01" for the IST month containing this instant.
export function monthStartOf(date: Date): string {
  return `${istDateString(date).slice(0, 7)}-01`;
}

export function monthBounds(monthStart: string) {
  const [y, m] = monthStart.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const startMs = istMidnightMs(monthStart);
  const endMs = istMidnightMs(next);
  return { startMs, endMs, startIso: new Date(startMs).toISOString(), endIso: new Date(endMs).toISOString() };
}

export function computeVisitProgress(
  userIds: string[],
  targets: VisitTargetRow[],
  events: VisitEvent[],
  bounds: { startMs: number; endMs: number },
): VisitProgressRow[] {
  const ids = [...new Set([...userIds, ...targets.map(t => t.user_id)])];
  const targetOf = new Map(targets.map(t => [t.user_id, Number(t.target_visits) || 0]));
  const booked = new Map<string, number>();
  const quotes = new Map<string, number>();
  for (const e of events) {
    const t = Date.parse(e.changed_at);
    if (!e.changed_by_id || t < bounds.startMs || t >= bounds.endMs) continue;
    if (e.new_stage === "visit_booked") booked.set(e.changed_by_id, (booked.get(e.changed_by_id) ?? 0) + 1);
    if (e.new_stage === "quote_sent") quotes.set(e.changed_by_id, (quotes.get(e.changed_by_id) ?? 0) + 1);
  }
  return ids.map(id => {
    const target = targetOf.get(id) ?? 0;
    const b = booked.get(id) ?? 0;
    return {
      user_id: id,
      target,
      booked: b,
      quotes: quotes.get(id) ?? 0,
      pct: target > 0 ? Math.min(100, Math.round((b / target) * 100)) : 0,
    };
  });
}
