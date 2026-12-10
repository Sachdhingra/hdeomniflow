// The in-Omni action queue: what each sales, service and accounts person must work on
// today, ranked. Pure functions only (no Supabase, no React) so the rules are unit-tested.
//
// No WhatsApp is needed. Every signal comes from data inside Omni:
//  - sales: deals (lead_deals) whose next step is due, unanswered "yes" leads, quotes
//    that have gone quiet.
//  - service: jobs not completed whose visit date has arrived.
//  - accounts: service approvals and card bills still waiting.
//
// Sales outcomes are written through the record_deal_action RPC, which enforces the same
// stage rules as TRANSITIONS below. Service and accounts items clear only when the real
// record changes (job completed, approval decided), so there is no "mark done" shortcut.

export type QueueArea = "sales" | "service" | "accounts";

export type DealOutcome =
  | "contacted"
  | "visit_booked"
  | "quote_sent"
  | "negotiation"
  | "won"
  | "lost"
  | "snooze";

export interface QueueAction {
  key: DealOutcome | "reschedule" | "open" | "open_deal";
  label: string;
  // "note" = a reason is required, "date" = a date is required.
  needs?: "note" | "date";
  tone?: "primary" | "danger" | "neutral";
  route?: string;
}

export interface QueueItem {
  key: string; // area:refId, stable across refreshes
  area: QueueArea;
  refId: string;
  title: string;
  reason: string;
  // Days late (0 = due today). Drives ranking and escalation.
  ageDays: number;
  // Waiting long enough that an admin should see it in the huddle.
  escalated: boolean;
  value: number;
  ownerId: string | null;
  route: string;
  actions: QueueAction[];
}

export const ESCALATE_AFTER_DAYS = 2;
export const NOT_CONTACTED_HOURS = 24;
export const QUOTE_WAIT_DAYS = 3;
export const SNOOZE_MAX_DAYS = 3;
export const RESCHEDULE_MAX_DAYS = 7;
// A working lead with no touch for this many days is prompted into the queue.
export const UNTOUCHED_DAYS = 3;

export type DealStage =
  | "yes_received"
  | "contacted"
  | "visit_booked"
  | "quote_sent"
  | "negotiation"
  | "won"
  | "lost";

const OPEN_STAGES: DealStage[] = ["yes_received", "contacted", "visit_booked", "quote_sent", "negotiation"];

// Which stages each stage-moving outcome may start from. Mirrored in record_deal_action (SQL).
// won / lost can close any open deal, so they are not listed here.
export const TRANSITIONS: Partial<Record<DealOutcome, DealStage[]>> = {
  contacted: ["yes_received"],
  visit_booked: ["yes_received", "contacted"],
  quote_sent: ["contacted", "visit_booked"],
  negotiation: ["quote_sent"],
};

export const NEXT_STEP_FOR: Partial<Record<DealStage, string>> = {
  contacted: "Book customer visit",
  visit_booked: "Prepare and send quote",
  quote_sent: "Follow up on quote",
  negotiation: "Agree final terms",
};

const OUTCOME_LABEL: Record<DealOutcome, string> = {
  contacted: "Customer contacted",
  visit_booked: "Visit booked",
  quote_sent: "Quote sent",
  negotiation: "In negotiation",
  won: "Won",
  lost: "Lost",
  snooze: "Snooze",
};

// The buttons a rep may press for a deal in this stage. Exported so the UI and tests agree.
export function dealActionsFor(stage: DealStage): QueueAction[] {
  if (!OPEN_STAGES.includes(stage)) return [];
  const moves = (Object.keys(TRANSITIONS) as DealOutcome[])
    .filter(o => (TRANSITIONS[o] ?? []).includes(stage))
    .map(o => ({ key: o, label: OUTCOME_LABEL[o] }) as QueueAction);
  const actions: QueueAction[] = [...moves, { key: "won", label: "Won", tone: "primary" }, { key: "lost", label: "Lost", needs: "note", tone: "danger" }, { key: "snooze", label: "Snooze", needs: "date", tone: "neutral" }];
  return actions;
}

const DAY_MS = 86_400_000;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const dayDiff = (later: string, earlier: string) =>
  Math.round((Date.parse(`${later}T00:00:00Z`) - Date.parse(`${earlier}T00:00:00Z`)) / DAY_MS);
const hoursSince = (iso: string | null | undefined, now: number) =>
  iso ? Math.max(0, (now - Date.parse(iso)) / 3_600_000) : 0;
const daysSince = (iso: string | null | undefined, now: number) => Math.floor(hoursSince(iso, now) / 24);

// ── sales ────────────────────────────────────────────────────────────────────
export interface DealLite {
  lead_id: string;
  customer_name: string;
  value: number | string | null;
  stage: DealStage;
  stage_started_at: string;
  yes_received_at: string;
  next_step: string | null;
  next_step_due_date: string | null;
  owner_id?: string | null;
}

export function salesItems(deals: DealLite[], today: string, now: number): QueueItem[] {
  const items: QueueItem[] = [];
  for (const d of deals) {
    if (!OPEN_STAGES.includes(d.stage)) continue;
    let ageDays: number;
    let reason: string;
    if (d.next_step_due_date && d.next_step_due_date <= today) {
      ageDays = dayDiff(today, d.next_step_due_date);
      const when = ageDays === 0 ? "due today" : `${plural(ageDays, "day")} overdue`;
      reason = `${d.next_step || "Next step"} · ${when}`;
    } else if (d.stage === "yes_received" && hoursSince(d.yes_received_at, now) >= NOT_CONTACTED_HOURS) {
      ageDays = daysSince(d.yes_received_at, now);
      reason = `Said yes ${plural(Math.max(ageDays, 1), "day")} ago, not contacted yet`;
    } else if (d.stage === "quote_sent" && daysSince(d.stage_started_at, now) >= QUOTE_WAIT_DAYS) {
      ageDays = daysSince(d.stage_started_at, now);
      reason = `Quote out ${plural(ageDays, "day")}, no answer recorded`;
    } else {
      continue;
    }
    const value = Number(d.value || 0);
    items.push({
      key: `sales:${d.lead_id}`,
      area: "sales",
      refId: d.lead_id,
      title: d.customer_name,
      reason,
      ageDays,
      escalated: ageDays >= ESCALATE_AFTER_DAYS,
      value,
      ownerId: d.owner_id ?? null,
      route: "/leads/deals",
      actions: dealActionsFor(d.stage),
    });
  }
  return items;
}

// Snooze/reschedule dates must be a real future day inside the allowed window.
export function isValidSnoozeDate(date: string, today: string): boolean {
  const n = dayDiff(date, today);
  return n >= 1 && n <= SNOOZE_MAX_DAYS;
}
export function isValidRescheduleDate(date: string, today: string): boolean {
  const n = dayDiff(date, today);
  return n >= 1 && n <= RESCHEDULE_MAX_DAYS;
}

// ── untouched leads ──────────────────────────────────────────────────────────
export interface LeadTouchLite {
  id: string;
  customer_name: string;
  value: number | string | null;
  status: string;
  last_follow_up: string | null;
  created_at: string | null;
  ownerId: string | null;
}

// Working leads (not in the pipeline) that nobody has touched for UNTOUCHED_DAYS. Their
// age counts only the days past that window, so they escalate 2 days after the prompt.
export function untouchedLeadItems(leads: LeadTouchLite[], inPipeline: Set<string>, now: number): QueueItem[] {
  const items: QueueItem[] = [];
  for (const l of leads) {
    if (inPipeline.has(l.id)) continue;
    const last = l.last_follow_up ?? l.created_at;
    if (!last) continue;
    const days = daysSince(last, now);
    if (days < UNTOUCHED_DAYS) continue;
    const ageDays = days - UNTOUCHED_DAYS;
    items.push({
      key: `sales:lead:${l.id}`,
      area: "sales",
      refId: l.id,
      title: l.customer_name,
      reason: `No touch for ${plural(days, "day")} · not in the pipeline yet`,
      ageDays,
      escalated: ageDays >= ESCALATE_AFTER_DAYS,
      value: Number(l.value || 0),
      ownerId: l.ownerId,
      route: "/leads/board",
      actions: [
        { key: "open_deal", label: "Mark interested", tone: "primary" },
        { key: "open", label: "Log follow-up", route: "/leads/board", tone: "neutral" },
      ],
    });
  }
  return items;
}

// ── service ──────────────────────────────────────────────────────────────────
export interface JobLite {
  id: string;
  customer_name: string;
  date_to_attend: string | null;
  assigned_agent: string | null;
  status: string;
  value: number | string | null;
}

// Jobs whose visit date has arrived and are not completed. Unassigned ones need an agent;
// assigned ones need completing or rescheduling.
export function serviceItems(jobs: JobLite[], today: string): QueueItem[] {
  const items: QueueItem[] = [];
  for (const j of jobs) {
    if (j.status === "completed" || !j.date_to_attend || j.date_to_attend > today) continue;
    const ageDays = dayDiff(today, j.date_to_attend);
    const when = ageDays === 0 ? "due today" : `${plural(ageDays, "day")} late`;
    const reason = j.assigned_agent ? `Not completed · ${when}` : `No agent assigned · ${when}`;
    const actions: QueueAction[] = j.assigned_agent
      ? [
          { key: "open", label: "Open job", route: "/service-jobs", tone: "primary" },
          { key: "reschedule", label: "Reschedule", needs: "date", tone: "neutral" },
        ]
      : [{ key: "open", label: "Assign agent", route: "/service-jobs", tone: "primary" }];
    items.push({
      key: `service:${j.id}`,
      area: "service",
      refId: j.id,
      title: j.customer_name,
      reason,
      ageDays,
      escalated: ageDays >= ESCALATE_AFTER_DAYS,
      value: Number(j.value || 0),
      ownerId: j.assigned_agent,
      route: "/service-jobs",
      actions,
    });
  }
  return items;
}

// ── accounts ─────────────────────────────────────────────────────────────────
export interface ApprovalJobLite {
  id: string;
  customer_name: string;
  value: number | string | null;
  completed_at: string | null;
  updated_at: string | null;
}
export interface ApprovalBillLite {
  id: string;
  bill_reference: string | null;
  net_bill_amount: number | string | null;
  created_at: string | null;
}

// Every service approval and card bill still pending, oldest first in the queue.
export function accountsItems(jobs: ApprovalJobLite[], bills: ApprovalBillLite[], now: number): QueueItem[] {
  const items: QueueItem[] = [];
  for (const j of jobs) {
    const ageDays = daysSince(j.completed_at ?? j.updated_at, now);
    items.push({
      key: `accounts:job:${j.id}`,
      area: "accounts",
      refId: j.id,
      title: j.customer_name,
      reason: `Service approval waiting ${plural(ageDays, "day")}`,
      ageDays,
      escalated: ageDays >= ESCALATE_AFTER_DAYS,
      value: Number(j.value || 0),
      ownerId: null,
      route: "/accounts/approvals",
      actions: [{ key: "open", label: "Review approval", route: "/accounts/approvals", tone: "primary" }],
    });
  }
  for (const b of bills) {
    const ageDays = daysSince(b.created_at, now);
    items.push({
      key: `accounts:bill:${b.id}`,
      area: "accounts",
      refId: b.id,
      title: b.bill_reference ? `Bill ${b.bill_reference}` : "Card bill",
      reason: `Card bill waiting ${plural(ageDays, "day")}`,
      ageDays,
      escalated: ageDays >= ESCALATE_AFTER_DAYS,
      value: Number(b.net_bill_amount || 0),
      ownerId: null,
      route: "/card-bills",
      actions: [{ key: "open", label: "Review bill", route: "/card-bills", tone: "primary" }],
    });
  }
  return items;
}

// Escalated first, then the longest wait, then the biggest value.
export function rankQueue(items: QueueItem[]): QueueItem[] {
  return [...items].sort(
    (a, b) =>
      Number(b.escalated) - Number(a.escalated) ||
      b.ageDays - a.ageDays ||
      b.value - a.value ||
      a.key.localeCompare(b.key),
  );
}

export interface QueueSummary {
  total: number;
  escalated: number;
  byArea: Record<QueueArea, number>;
}

export function summarizeQueue(items: QueueItem[]): QueueSummary {
  const byArea: Record<QueueArea, number> = { sales: 0, service: 0, accounts: 0 };
  let escalated = 0;
  for (const i of items) {
    byArea[i.area] += 1;
    if (i.escalated) escalated += 1;
  }
  return { total: items.length, escalated, byArea };
}

// ── who hears about an overdue item (used by the queue-alerts edge function) ──
export type Recipient = { kind: "user" | "role"; id: string };
export const recipientKey = (r: Recipient) => (r.kind === "role" ? `role:${r.id}` : r.id);

// Sales and service items go to their owner. Unassigned service jobs go to the service head,
// service approvals and card bills to accounts. Leads with no owner reach nobody.
export function recipientFor(item: QueueItem): Recipient | null {
  if (item.area === "accounts") return { kind: "role", id: "accounts" };
  if (item.area === "service") return item.ownerId ? { kind: "user", id: item.ownerId } : { kind: "role", id: "service_head" };
  return item.ownerId ? { kind: "user", id: item.ownerId } : null;
}

