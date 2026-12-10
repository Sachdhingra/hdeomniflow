import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import {
  accountsItems,
  rankQueue,
  salesItems,
  serviceItems,
  summarizeQueue,
  type DealLite,
  type DealOutcome,
  type JobLite,
  type QueueItem,
  type QueueSummary,
} from "@/lib/actionQueue";
import { istDateString } from "../../supabase/functions/_shared/coach-metrics";

// Loads the in-Omni action queue for the signed-in person. Every query runs under RLS,
// so a rep sees only their own deals; admins see everything (for the huddle). No
// WhatsApp data is read.

export const todayIst = () => istDateString(new Date());

export interface QualifyLead {
  id: string;
  customer_name: string;
  value: number;
  status: string;
  ownerId: string | null;
}

export interface ActionQueueState {
  items: QueueItem[];
  qualify: QualifyLead[];
  openDeal: (leadId: string) => Promise<string | null>;
  summary: QueueSummary;
  ownerNames: Record<string, string>;
  loading: boolean;
  error: string | null;
  reload: () => void;
  recordDealAction: (leadId: string, outcome: DealOutcome, note?: string, nextDate?: string) => Promise<string | null>;
  rescheduleJob: (jobId: string, nextDate: string, note?: string) => Promise<string | null>;
}

export function useActionQueue(): ActionQueueState {
  const { user } = useAuth();
  const role = user?.role;
  const isAdmin = role === "admin";
  const wantsSales = role === "sales" || isAdmin;
  const wantsService = role === "service_head" || isAdmin;
  const wantsAccounts = role === "accounts" || isAdmin;

  const [items, setItems] = useState<QueueItem[]>([]);
  const [qualify, setQualify] = useState<QualifyLead[]>([]);
  const [ownerNames, setOwnerNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!user || !role) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    (async () => {
      try {
        const today = todayIst();
        const now = Date.now();
        const all: QueueItem[] = [];

        if (wantsSales) {
          const { data, error: e } = await (supabase as any)
            .from("lead_deals")
            .select(
              "lead_id,stage,stage_started_at,yes_received_at,next_step,next_step_due_date,owner_id,leads!inner(customer_name,value_in_rupees,deleted_at)",
            )
            .not("stage", "in", "(won,lost)")
            .is("leads.deleted_at", null);
          if (e) throw e;
          const deals: DealLite[] = (data ?? []).map((r: any) => ({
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
        }

        if (wantsService) {
          const { data, error: e } = await (supabase as any)
            .from("service_jobs")
            .select("id,customer_name,date_to_attend,assigned_agent,status,value")
            .is("deleted_at", null)
            .neq("status", "completed")
            .lte("date_to_attend", today);
          if (e) throw e;
          all.push(...serviceItems((data ?? []) as JobLite[], today));
        }

        if (wantsAccounts) {
          const [jobsRes, billsRes] = await Promise.all([
            (supabase as any)
              .from("service_jobs")
              .select("id,customer_name,value,completed_at,updated_at")
              .is("deleted_at", null)
              .eq("accounts_approval_status", "pending"),
            (supabase as any)
              .from("card_bill_entries")
              .select("id,bill_reference,net_bill_amount,created_at")
              .eq("approval_status", "pending"),
          ]);
          if (jobsRes.error) throw jobsRes.error;
          if (billsRes.error) throw billsRes.error;
          all.push(...accountsItems(jobsRes.data ?? [], billsRes.data ?? [], now));
        }

        // Admins see who owns each deal in the huddle.
        const ownerIds = [...new Set(all.map(i => i.ownerId).filter((x): x is string => !!x))];
        let names: Record<string, string> = {};
        if (isAdmin && ownerIds.length) {
          const { data } = await supabase.from("profiles").select("id,name").in("id", ownerIds);
          names = Object.fromEntries((data ?? []).map((p: any) => [p.id, p.name]));
        }

        // Leads a rep is working but that are not in the pipeline yet. Staff mark the
        // interested ones themselves, so this list is a prompt, not an escalation.
        let qualifyRows: QualifyLead[] = [];
        if (wantsSales) {
          let q = (supabase as any)
            .from("leads")
            .select("id,customer_name,value_in_rupees,status,assigned_to")
            .is("deleted_at", null)
            .in("status", ["new", "contacted", "follow_up"])
            .order("value_in_rupees", { ascending: false })
            .limit(40);
          if (!isAdmin) q = q.eq("assigned_to", user.id);
          const { data: leadRows, error: le } = await q;
          if (le) throw le;
          const ids: string[] = (leadRows ?? []).map((l: any) => l.id);
          if (ids.length) {
            const { data: dealRows, error: de } = await (supabase as any)
              .from("lead_deals").select("lead_id").in("lead_id", ids);
            if (de) throw de;
            const inPipeline = new Set((dealRows ?? []).map((d: any) => d.lead_id));
            qualifyRows = (leadRows ?? [])
              .filter((l: any) => !inPipeline.has(l.id))
              .slice(0, 15)
              .map((l: any) => ({
                id: l.id,
                customer_name: l.customer_name ?? "Customer",
                value: Number(l.value_in_rupees || 0),
                status: l.status,
                ownerId: l.assigned_to ?? null,
              }));
          }
        }

        if (!cancelled) {
          setQualify(qualifyRows);
          setItems(rankQueue(all));
          setOwnerNames(names);
        }
      } catch (err: any) {
        if (!cancelled) setError(err?.message ?? "Could not load the action queue");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, role, wantsSales, wantsService, wantsAccounts, isAdmin, tick]);

  const reload = useCallback(() => setTick(t => t + 1), []);

  const recordDealAction = useCallback<ActionQueueState["recordDealAction"]>(
    async (leadId, outcome, note, nextDate) => {
      const { error: e } = await (supabase as any).rpc("record_deal_action", {
        p_lead_id: leadId,
        p_outcome: outcome,
        p_note: note ?? null,
        p_next_date: nextDate ?? null,
      });
      if (e) return e.message ?? "Could not record that";
      reload();
      return null;
    },
    [reload],
  );

  const rescheduleJob = useCallback<ActionQueueState["rescheduleJob"]>(
    async (jobId, nextDate, note) => {
      const { error: e } = await (supabase as any).rpc("reschedule_service_job", {
        p_job_id: jobId,
        p_next_date: nextDate,
        p_note: note ?? null,
      });
      if (e) return e.message ?? "Could not reschedule";
      reload();
      return null;
    },
    [reload],
  );

  const openDeal = useCallback<ActionQueueState["openDeal"]>(
    async leadId => {
      const { error: e } = await (supabase as any).rpc("open_lead_deal", { p_lead_id: leadId });
      if (e) return e.message ?? "Could not start the deal";
      reload();
      return null;
    },
    [reload],
  );

  const summary = useMemo(() => summarizeQueue(items), [items]);

  return { items, qualify, openDeal, summary, ownerNames, loading, error, reload, recordDealAction, rescheduleJob };
}
