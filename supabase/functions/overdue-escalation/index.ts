/**
 * overdue-escalation — escalates open leads whose follow-up date has passed.
 *
 *   POST { dry_run? }   x-internal-secret (pg_cron)  OR  an admin's user JWT
 *
 *   1 day late  → one reminder to the assigned salesperson
 *   3 days late → one digest to every admin (per salesperson)
 *   7 days late → one reassign suggestion to every admin
 *
 * Tiers match the EXACT number of days late, so a lead triggers each tier once,
 * and a per-recipient/per-tier/per-day guard stops a second cron run duplicating.
 * Internal notifications only: rows in `notifications` are pushed to the staff app
 * by the existing trigger. No customer is contacted.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { addDays, istDateString } from "../_shared/coach-metrics.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const INTERNAL_SECRET = Deno.env.get("LOYALTY_CRON_SECRET") ?? "";
const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-internal-secret",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

type Lead = { id: string; customer_name: string; assigned_to: string | null; next_follow_up_date: string };
const NOTE_TYPE = { rep: "overdue_1d", digest: "overdue_3d", reassign: "overdue_7d" } as const;
const names = (ls: Lead[], n = 3) =>
  ls.slice(0, n).map(l => l.customer_name).join(", ") + (ls.length > n ? ` +${ls.length - n} more` : "");

async function authorized(req: Request): Promise<boolean> {
  const hs = req.headers.get("x-internal-secret");
  if (INTERNAL_SECRET && hs && hs === INTERNAL_SECRET) return true;
  const auth = req.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) return false;
  const userClient = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data } = await userClient.auth.getUser();
  if (!data?.user?.id) return false;
  const { data: isAdmin } = await admin.rpc("has_role", { _user_id: data.user.id, _role: "admin" });
  return isAdmin === true;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!(await authorized(req))) return json({ error: "Unauthorized" }, 401);

  try {
    const body = await req.json().catch(() => ({}));
    const dryRun = body?.dry_run === true;
    const today = istDateString(new Date());
    const dayStart = `${today}T00:00:00+05:30`;
    const dates = { d1: addDays(today, -1), d3: addDays(today, -3), d7: addDays(today, -7) };

    // Open leads that hit exactly one of the three tiers today.
    const leads: Lead[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await admin.from("leads")
        .select("id,customer_name,assigned_to,next_follow_up_date")
        .is("deleted_at", null)
        .not("status", "in", "(won,lost,converted)")
        .in("next_follow_up_date", [dates.d1, dates.d3, dates.d7])
        .order("id").range(from, from + 999);
      if (error) throw new Error(error.message);
      leads.push(...((data ?? []) as Lead[]));
      if (!data || data.length < 1000) break;
    }

    const [{ data: adminRows }, { data: profiles }] = await Promise.all([
      admin.from("user_roles").select("user_id").eq("role", "admin"),
      admin.from("profiles").select("id,name").eq("active", true),
    ]);
    const adminIds = (adminRows ?? []).map((r: any) => r.user_id as string);
    const nameOf = (id: string | null) => (profiles ?? []).find((p: any) => p.id === id)?.name ?? "Unassigned";
    const byOwner = (ls: Lead[]) => {
      const m = new Map<string, Lead[]>();
      ls.forEach(l => m.set(l.assigned_to ?? "none", [...(m.get(l.assigned_to ?? "none") ?? []), l]));
      return m;
    };

    const planned: { user_id: string; type: string; message: string; link: string }[] = [];
    const l1 = leads.filter(l => l.next_follow_up_date === dates.d1 && l.assigned_to);
    for (const [owner, ls] of byOwner(l1))
      planned.push({ user_id: owner, type: NOTE_TYPE.rep,
        message: `⏰ ${ls.length} follow-up${ls.length > 1 ? "s are" : " is"} 1 day late: ${names(ls)}. Please contact today.`,
        link: "/leads?filter=overdue" });

    const l3 = leads.filter(l => l.next_follow_up_date === dates.d3);
    for (const [owner, ls] of byOwner(l3))
      for (const a of adminIds)
        planned.push({ user_id: a, type: NOTE_TYPE.digest,
          message: `⚠️ ${nameOf(owner === "none" ? null : owner)} has ${ls.length} lead${ls.length > 1 ? "s" : ""} 3 days overdue: ${names(ls)}.`,
          link: "/leads?filter=overdue" });

    const l7 = leads.filter(l => l.next_follow_up_date === dates.d7);
    for (const [owner, ls] of byOwner(l7))
      for (const a of adminIds)
        planned.push({ user_id: a, type: NOTE_TYPE.reassign,
          message: `🔁 Consider reassigning ${ls.length} lead${ls.length > 1 ? "s" : ""} from ${nameOf(owner === "none" ? null : owner)} — 7 days overdue: ${names(ls)}.`,
          link: "/leads?filter=overdue" });

    // Skip anything already sent today (second cron run / manual re-run).
    const { data: already } = await admin.from("notifications").select("user_id,type")
      .in("type", Object.values(NOTE_TYPE)).gte("created_at", dayStart);
    const seen = new Set((already ?? []).map((r: any) => `${r.user_id}|${r.type}`));
    // One notification per recipient per tier per day: merge several owners' lines into one.
    const merged = new Map<string, { user_id: string; type: string; message: string; link: string }>();
    for (const p of planned) {
      const k = `${p.user_id}|${p.type}`;
      if (seen.has(k)) continue;
      const prev = merged.get(k);
      merged.set(k, prev ? { ...prev, message: `${prev.message}\n${p.message}` } : p);
    }
    const toSend = [...merged.values()];

    if (!dryRun && toSend.length) {
      const { error } = await admin.from("notifications").insert(toSend);
      if (error) throw new Error(error.message);
    }
    return json({ ok: true, dry_run: dryRun, day: today, candidates: leads.length, planned: planned.length, sent: dryRun ? 0 : toSend.length, preview: dryRun ? toSend : undefined });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
