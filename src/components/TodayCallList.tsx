import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Phone, MessageCircle, ListChecks, AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useData } from "@/contexts/DataContext";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

type L = {
  id: string; customer_name: string; customer_phone: string; status: string;
  value_in_rupees: number | null; next_follow_up_date: string | null; last_follow_up: string | null;
  last_inbound_intent: string | null; follow_up_reply_state: string | null;
  needs_personal_call: boolean | null; assigned_to: string | null;
  neighborhood: string | null; journey_stage: string | null; dead_lead: boolean | null;
};

const COLS = "id,customer_name,customer_phone,status,value_in_rupees,next_follow_up_date,last_follow_up,last_inbound_intent,follow_up_reply_state,needs_personal_call,assigned_to,neighborhood,journey_stage,dead_lead";
const daysSince = (iso: string | null) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : 999);
const digits = (p: string) => p.replace(/\D/g, "").slice(-10);

/** Rank: overdue/past due → replied-interested → no touch 7+ days → higher value. */
function rank(l: L, today: string): { score: number; reason: string } {
  const due = l.next_follow_up_date;
  const pastDays = due && due < today ? Math.floor((new Date(today).getTime() - new Date(due).getTime()) / 86400000) : 0;
  if (l.status === "overdue" || pastDays > 0) return { score: 1000 + pastDays, reason: pastDays ? `Overdue ${pastDays}d` : "Overdue" };
  if (l.follow_up_reply_state === "interested" || l.follow_up_reply_state === "reason_requested" || l.needs_personal_call || /interest|buy|price|visit/i.test(l.last_inbound_intent || ""))
    return { score: 800, reason: "Customer replied – interested" };
  if (due === today) return { score: 700, reason: "Follow-up due today" };
  const idle = daysSince(l.last_follow_up);
  if (idle >= 7) return { score: 400 + Math.min(idle, 60), reason: `No contact ${idle >= 999 ? "yet" : idle + "d"}` };
  return { score: 0, reason: "" };
}

const TodayCallList = () => {
  const { user } = useAuth();
  const { leads: loaded } = useData();
  const [rows, setRows] = useState<L[] | null>(null);
  const isAdmin = user?.role === "admin";
  const today = new Date().toISOString().split("T")[0];

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    (async () => {
      const all: L[] = [];
      for (let from = 0; from < 20000; from += 1000) {
        let q: any = supabase.from("leads").select(COLS).is("deleted_at", null)
          .not("status", "in", "(won,lost,converted)").order("id").range(from, from + 999);
        if (!isAdmin) q = q.or(`assigned_to.eq.${user.id},created_by.eq.${user.id}`);
        const { data, error } = await q;
        if (error) return;
        all.push(...((data as L[]) || []));
        if (!data || data.length < 1000) break;
      }
      if (!cancelled) setRows(all);
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [user?.id, isAdmin, loaded]);

  const { queue, issues } = useMemo(() => {
    const open = rows || [];
    const queue = open
      .filter(l => !l.dead_lead)
      .map(l => ({ l, ...rank(l, today) }))
      .filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score || Number(b.l.value_in_rupees || 0) - Number(a.l.value_in_rupees || 0));
    const phoneCount = new Map<string, number>();
    open.forEach(l => phoneCount.set(digits(l.customer_phone), (phoneCount.get(digits(l.customer_phone)) || 0) + 1));
    const issues = {
      duplicatePhones: [...phoneCount.values()].filter(n => n > 1).length,
      noValue: open.filter(l => !Number(l.value_in_rupees)).length,
      noArea: open.filter(l => !l.neighborhood).length,
      noStage: open.filter(l => !l.journey_stage).length,
      noFollowUp: open.filter(l => !l.next_follow_up_date).length,
    };
    return { queue, issues };
  }, [rows, today]);

  if (!rows) return null;
  const top = queue.slice(0, 15);
  const issueList = [
    [issues.noFollowUp, "open leads with no follow-up date"],
    [issues.duplicatePhones, "phone numbers used by more than one open lead"],
    [issues.noValue, "open leads with no value"],
    [issues.noArea, "open leads with no area"],
    [issues.noStage, "open leads with no journey stage"],
  ].filter(([n]) => (n as number) > 0);

  return (
    <Card className="shadow-card">
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-bold flex items-center gap-2"><ListChecks className="w-4 h-4 text-primary" />Today's call list</p>
          <span className="text-xs text-muted-foreground">{queue.length} to work · showing {top.length}</span>
        </div>
        {top.length === 0 && <p className="text-sm text-muted-foreground">Nothing urgent. Every open lead is up to date.</p>}
        <ul className="divide-y">
          {top.map(({ l, reason }) => (
            <li key={l.id} className="py-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{l.customer_name}</p>
                <p className="text-xs text-muted-foreground truncate">
                  <Badge variant="outline" className="mr-1">{reason}</Badge>
                  {Number(l.value_in_rupees) > 0 && `₹${Number(l.value_in_rupees).toLocaleString("en-IN")}`}
                </p>
              </div>
              <div className="flex gap-2 shrink-0">
                <a href={`tel:${l.customer_phone}`} aria-label={`Call ${l.customer_name}`} className="p-2 rounded-md bg-primary/10 text-primary"><Phone className="w-4 h-4" /></a>
                <a href={`https://wa.me/91${digits(l.customer_phone)}`} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${l.customer_name}`} className="p-2 rounded-md bg-success/10 text-success"><MessageCircle className="w-4 h-4" /></a>
              </div>
            </li>
          ))}
        </ul>
        {issueList.length > 0 && (
          <div className="rounded-md bg-warning/10 border border-warning/30 p-2 text-xs space-y-0.5">
            <p className="font-semibold flex items-center gap-1 text-warning"><AlertTriangle className="w-3 h-3" />Data to fix</p>
            {issueList.map(([n, label]) => <p key={label as string}>{n as number} {label as string}</p>)}
            <Link to="/leads/board" className="underline text-primary">Open lead board</Link>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export default TodayCallList;
