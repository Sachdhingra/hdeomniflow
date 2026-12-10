/**
 * queue-alerts — pushes overdue action-queue items to the people who own them, through
 * OneSignal (via send-staff-push, the same sender used for chat and lead alerts).
 *
 * Runs from a schedule every 30 minutes, 9:30 am to 7 pm IST. It:
 *   - refreshes automatic visit targets,
 *   - loads every queue item with the service role, using the shared rules in
 *     _shared/action-queue.ts (the same ones the app shows),
 *   - keeps only escalated items (2+ days late),
 *   - sends one push per recipient per run, and logs each item in queue_alert_log so the
 *     same item is not pushed twice on the same day,
 *   - pushes a visit-target-reached alert once per rep per month.
 *
 * Recipients:
 *   sales owner        -> that rep (user_ids)
 *   unassigned service -> service_head role
 *   service approvals  -> accounts role
 *   visit target met   -> the rep, once per month
 *
 * Auth: x-internal-secret = LOYALTY_CRON_SECRET (same secret as send-staff-push).
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.100.1";
import {
  accountsItems,
  recipientFor,
  recipientKey,
  rankQueue,
  salesItems,
  serviceItems,
  untouchedLeadItems,
  type DealLite,
  type JobLite,
  type LeadTouchLite,
  type QueueItem,
  type Recipient,
} from "../_shared/action-queue.ts";
import { computeVisitProgress, monthBounds, monthStartOf, type VisitEvent, type VisitTargetRow } from "../_shared/visit-targets.ts";
import { istDateString } from "../_shared/coach-metrics.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const INTERNAL_SECRET = Deno.env.get("LOYALTY_CRON_SECRET") ?? "";

// Created per request, after the configuration check, so a missing variable returns an error
// instead of crashing the function at load.
const db = () => createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, x-internal-secret, authorization",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });


// Every queue item across all owners, computed exactly as the app computes its own list.
async function loadAllItems(today: string, now: number): Promise<QueueItem[]> {
  const supabase = db();
  const all: QueueItem[] = [];

  const { data: dealRows, error: de } = await supabase
    .from("lead_deals")
    .select("lead_id,stage,stage_started_at,yes_received_at,next_step,next_step_due_date,owner_id,leads!inner(customer_name,value_in_rupees,deleted_at)")
    .not("stage", "in", "(won,lost)")
    .is("leads.deleted_at", null);
  if (de) throw de;
  const deals: DealLite[] = (dealRows ?? []).map((r: any) => ({
    lead_id: r.lead_id,
    customer_name: r.leads?.customer_name ?? "Customer",
    value: r.leads?.value_in_rupees ?? 0,
    stage: r.stage,
    stage_started_at: r.stage_started_at,
    yes_received_at: r.yes_received_at,
    next_step: r.next_step,
    next_step_due_date: r.next_step_due_date,
    owner_id: r.owner_id,
  }));
  all.push(...salesItems(deals, today, now));

  const { data: leadRows, error: le } = await supabase
    .from("leads")
    .select("id,customer_name,value_in_rupees,status,last_follow_up,created_at,assigned_to")
    .is("deleted_at", null)
    .in("status", ["new", "contacted", "follow_up"])
    .order("value_in_rupees", { ascending: false })
    .limit(1000);
  if (le) throw le;
  const leads: LeadTouchLite[] = (leadRows ?? []).map((l: any) => ({
    id: l.id,
    customer_name: l.customer_name ?? "Customer",
    value: l.value_in_rupees,
    status: l.status,
    last_follow_up: l.last_follow_up,
    created_at: l.created_at,
    ownerId: l.assigned_to ?? null,
  }));
  const inPipeline = new Set<string>();
  const ids = leads.map(l => l.id);
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase.from("lead_deals").select("lead_id").in("lead_id", ids.slice(i, i + 200));
    if (error) throw error;
    (data ?? []).forEach((d: any) => inPipeline.add(d.lead_id));
  }
  all.push(...untouchedLeadItems(leads, inPipeline, now));

  const { data: jobRows, error: je } = await supabase
    .from("service_jobs")
    .select("id,customer_name,date_to_attend,assigned_agent,status,value")
    .is("deleted_at", null)
    .neq("status", "completed")
    .lte("date_to_attend", today);
  if (je) throw je;
  all.push(...serviceItems((jobRows ?? []) as JobLite[], today));

  const [approvalJobs, bills] = await Promise.all([
    supabase.from("service_jobs").select("id,customer_name,value,completed_at,updated_at").is("deleted_at", null).eq("accounts_approval_status", "pending"),
    supabase.from("card_bill_entries").select("id,bill_reference,net_bill_amount,created_at").eq("approval_status", "pending"),
  ]);
  if (approvalJobs.error) throw approvalJobs.error;
  if (bills.error) throw bills.error;
  all.push(...accountsItems(approvalJobs.data ?? [], bills.data ?? [], now));

  return all;
}

// Already-sent keys: "itemKey|recipient|sentOn". Covers this month, so both the daily queue
// alerts and the once-a-month visit-target alert are checked against one set.
async function loadSent(monthStart: string): Promise<Set<string>> {
  const { data, error } = await db()
    .from("queue_alert_log")
    .select("item_key,recipient,sent_on")
    .gte("sent_on", monthStart);
  if (error) throw error;
  return new Set((data ?? []).map((r: any) => `${r.item_key}|${r.recipient}|${r.sent_on}`));
}

async function sendPush(target: Record<string, unknown>, title: string, message: string): Promise<number> {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/send-staff-push`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-internal-secret": INTERNAL_SECRET },
    body: JSON.stringify({ ...target, type: "queue_overdue", title, message, data: { url: "/action-queue" } }),
  });
  if (!res.ok) {
    console.error("send-staff-push failed", res.status, await res.text());
    return 0;
  }
  const body = await res.json().catch(() => ({}));
  return Number(body.sent ?? 0);
}

async function visitTargetAlerts(monthStart: string, sent: Set<string>): Promise<number> {
  const supabase = db();
  const bounds = monthBounds(monthStart);
  const [{ data: targets, error: te }, { data: events, error: ee }] = await Promise.all([
    supabase.from("visit_targets").select("user_id,target_visits").eq("month", monthStart),
    supabase
      .from("lead_deal_history")
      .select("changed_by_id,new_stage,changed_at")
      .in("new_stage", ["visit_booked", "quote_sent"])
      .gte("changed_at", bounds.startIso)
      .lt("changed_at", bounds.endIso),
  ]);
  if (te) throw te;
  if (ee) throw ee;
  const rows = computeVisitProgress(
    (targets ?? []).map((t: any) => t.user_id),
    (targets ?? []) as VisitTargetRow[],
    (events ?? []) as VisitEvent[],
    bounds,
  );
  let pushes = 0;
  for (const r of rows) {
    if (r.target <= 0 || r.booked < r.target) continue;
    const itemKey = "visit_target";
    const key = `${itemKey}|${r.user_id}|${monthStart}`;
    if (sent.has(key)) continue;
    const n = await sendPush(
      { user_ids: [r.user_id] },
      "Visit target reached",
      `You have booked ${r.booked} of ${r.target} visits this month. Keep it going.`,
    );
    if (n > 0) {
      pushes++;
      await supabase.from("queue_alert_log").upsert(
        { item_key: itemKey, recipient: r.user_id, sent_on: monthStart },
        { onConflict: "item_key,recipient,sent_on", ignoreDuplicates: true },
      );
      sent.add(key);
    }
  }
  return pushes;
}

// Accepts the cron secret as x-internal-secret (pg_cron) or as a bearer token (managed schedules).
function isAuthorized(req: Request): boolean {
  if (!INTERNAL_SECRET) return false;
  if (req.headers.get("x-internal-secret") === INTERNAL_SECRET) return true;
  return req.headers.get("authorization") === `Bearer ${INTERNAL_SECRET}`;
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (!isAuthorized(req)) {
    return json({ error: "unauthorized" }, 401);
  }
  if (!SUPABASE_URL || !SERVICE_ROLE) {
    return json({ error: "server configuration missing" }, 500);
  }

  try {
    const now = Date.now();
    const today = istDateString(new Date(now));
    const monthStart = monthStartOf(new Date(now));
    // Keep automatic visit targets current (also covers the first run of a new month).
    const { error: rpcError } = await db().rpc("recalc_visit_targets");
    if (rpcError) throw rpcError;
    const sent = await loadSent(monthStart);

    // Group overdue items by recipient, skipping anything already sent for today.
    const escalated = rankQueue(await loadAllItems(today, now)).filter(i => i.escalated);
    const groups = new Map<string, { recipient: Recipient; items: QueueItem[] }>();
    for (const item of escalated) {
      const recipient = recipientFor(item);
      if (!recipient) continue;
      const key = recipientKey(recipient);
      if (sent.has(`${item.key}|${key}|${today}`)) continue;
      const g = groups.get(key) ?? { recipient, items: [] };
      g.items.push(item);
      groups.set(key, g);
    }

    let queuePushes = 0;
    let itemsLogged = 0;
    for (const g of groups.values()) {
      const n = g.items.length;
      const title = `${n} overdue item${n === 1 ? "" : "s"}`;
      const message = g.items.slice(0, 3).map(i => `${i.title}: ${i.reason}`).join(" · ");
      const target = g.recipient.kind === "role" ? { roles: [g.recipient.id] } : { user_ids: [g.recipient.id] };
      const delivered = await sendPush(target, title, message);
      if (delivered === 0) continue;
      queuePushes++;
      const rows = g.items.map(i => ({ item_key: i.key, recipient: recipientKey(g.recipient), sent_on: today }));
      const { error } = await db().from("queue_alert_log").upsert(rows, { onConflict: "item_key,recipient,sent_on", ignoreDuplicates: true });
      if (error) console.error("queue_alert_log insert failed", error.message);
      itemsLogged += rows.length;
    }

    const visitPushes = await visitTargetAlerts(monthStart, sent);
    return json({ ok: true, overdue: escalated.length, queue_pushes: queuePushes, items_logged: itemsLogged, visit_pushes: visitPushes });
  } catch (err: any) {
    console.error("queue-alerts failed", err?.message ?? err);
    return json({ error: err?.message ?? "queue-alerts failed" }, 500);
  }
});