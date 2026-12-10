import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { computeVisitProgress, monthBounds, type VisitEvent, type VisitProgressRow, type VisitTargetRow } from "@/lib/visitTargets";

export interface VisitProgressItem extends VisitProgressRow {
  name: string;
  source: "auto" | "manual" | null;
}

// Visits booked and quotes sent per salesperson for one IST month, against each target.
// "me" is the signed-in rep; "all" is every salesperson (admin page). RLS applies to all reads.
export function useVisitProgress(monthStart: string, scope: "me" | "all") {
  const { user } = useAuth();
  const [rows, setRows] = useState<VisitProgressItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const bounds = monthBounds(monthStart);
        const db = supabase as any;

        let userIds: string[] = [user.id];
        if (scope === "all") {
          const { data, error: re } = await db.from("user_roles").select("user_id").eq("role", "sales");
          if (re) throw re;
          userIds = (data ?? []).map((r: any) => r.user_id);
        }

        const [tRes, eRes] = await Promise.all([
          db.from("visit_targets").select("user_id,target_visits,source").eq("month", monthStart),
          db
            .from("lead_deal_history")
            .select("changed_by_id,new_stage,changed_at")
            .in("new_stage", ["visit_booked", "quote_sent"])
            .gte("changed_at", bounds.startIso)
            .lt("changed_at", bounds.endIso),
        ]);
        if (tRes.error) throw tRes.error;
        if (eRes.error) throw eRes.error;

        const progress = computeVisitProgress(
          userIds,
          (tRes.data ?? []) as VisitTargetRow[],
          (eRes.data ?? []) as VisitEvent[],
          bounds,
        );

        const sourceOf = new Map(((tRes.data ?? []) as any[]).map(t => [t.user_id, t.source as "auto" | "manual"]));
        const ids = progress.map(p => p.user_id);
        const names: Record<string, string> = {};
        if (ids.length) {
          const { data: profiles, error: pe } = await supabase.from("profiles").select("id,name").in("id", ids);
          if (pe) throw pe;
          (profiles ?? []).forEach((p: any) => (names[p.id] = p.name));
        }

        if (!cancelled) {
          setRows(
            progress
              .map(p => ({ ...p, name: names[p.user_id] ?? "Salesperson", source: sourceOf.get(p.user_id) ?? null }))
              .sort((a, b) => b.booked - a.booked || a.name.localeCompare(b.name)),
          );
        }
      } catch (err: any) {
        if (!cancelled) setError(err?.message ?? "Could not load visit progress");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, monthStart, scope, tick]);

  const reload = useCallback(() => setTick(t => t + 1), []);

  const saveTarget = useCallback(
    async (userId: string, target: number) => {
      if (!user) return "Not signed in";
      const { error: e } = await (supabase as any).from("visit_targets").upsert(
        { user_id: userId, month: monthStart, target_visits: target, source: "manual", updated_by: user.id, updated_at: new Date().toISOString() },
        { onConflict: "user_id,month" },
      );
      if (e) return e.message ?? "Could not save the target";
      reload();
      return null;
    },
    [user, monthStart, reload],
  );

  // Drop a manual override and go back to the lead-based target.
  const resetToAuto = useCallback(
    async (userId: string) => {
      const db = supabase as any;
      const { error: ue } = await db.from("visit_targets").update({ source: "auto" }).eq("user_id", userId).eq("month", monthStart);
      if (ue) return ue.message ?? "Could not reset the target";
      const { error: re } = await db.rpc("recalc_visit_target_for", { p_user: userId, p_month: monthStart });
      if (re) return re.message ?? "Could not recalculate the target";
      reload();
      return null;
    },
    [monthStart, reload],
  );

  return { rows, loading, error, reload, saveTarget, resetToAuto };
}
