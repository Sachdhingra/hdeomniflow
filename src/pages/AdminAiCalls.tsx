import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarCheck, Flame, Loader2, MessageCircle, PhoneIncoming, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import StatCard from "@/components/StatCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

// ai_calls is newer than the generated types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

interface AiCall {
  id: string;
  created_at: string;
  status: string | null;
  caller_phone: string | null;
  caller_name: string | null;
  duration_seconds: number | null;
  call_type: string | null;
  lead_temperature: string | null;
  products_interested: string | null;
  budget: string | null;
  area: string | null;
  visit_date_time: string | null;
  summary: string | null;
  staff_note: string | null;
  transcript: string | null;
  recording_url: string | null;
  lead_id: string | null;
  whatsapp_sent_at: string | null;
  whatsapp_error: string | null;
}

type Range = "today" | "7d" | "30d";
const RANGE_DAYS: Record<Range, number> = { today: 0, "7d": 7, "30d": 30 };

const OUTCOME_LABEL: Record<string, string> = {
  enquiry: "Enquiry",
  visit_booked: "Visit booked",
  measurement_booked: "Measurement booked",
  callback: "Callback",
  complaint: "Complaint",
  other: "Other",
};

const tempClass: Record<string, string> = {
  hot: "bg-red-100 text-red-700 border-red-200",
  warm: "bg-amber-100 text-amber-700 border-amber-200",
  cold: "bg-slate-100 text-slate-600 border-slate-200",
};

function sinceIso(range: Range): string {
  const istToday = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const start = new Date(`${istToday}T00:00:00+05:30`);
  start.setDate(start.getDate() - RANGE_DAYS[range]);
  return start.toISOString();
}

const time = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

const mins = (s: number | null) => (s == null ? "–" : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);

const AdminAiCalls = () => {
  const [range, setRange] = useState<Range>("7d");
  const [calls, setCalls] = useState<AiCall[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await db
      .from("ai_calls")
      .select("id,created_at,status,caller_phone,caller_name,duration_seconds,call_type,lead_temperature,products_interested,budget,area,visit_date_time,summary,staff_note,transcript,recording_url,lead_id,whatsapp_sent_at,whatsapp_error")
      .gte("created_at", sinceIso(range))
      .order("created_at", { ascending: false })
      .limit(500);
    setCalls((data ?? []) as AiCall[]);
    setLoading(false);
  }, [range]);

  useEffect(() => { load(); }, [load]);

  const stats = useMemo(() => {
    const done = calls.filter(c => c.status === "completed");
    return {
      total: calls.length,
      answered: done.length,
      hot: done.filter(c => c.lead_temperature === "hot").length,
      booked: done.filter(c => c.call_type === "visit_booked" || c.call_type === "measurement_booked").length,
      whatsapp: done.filter(c => c.whatsapp_sent_at).length,
      byOutcome: Object.entries(
        done.reduce<Record<string, number>>((acc, c) => {
          const k = c.call_type || "other";
          acc[k] = (acc[k] || 0) + 1;
          return acc;
        }, {}),
      ).sort((a, b) => b[1] - a[1]),
    };
  }, [calls]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">AI Calls</h1>
          <p className="text-sm text-muted-foreground">Calls answered by Riya, the AI phone agent</p>
        </div>
        <div className="flex gap-1">
          {(["today", "7d", "30d"] as Range[]).map(r => (
            <Button key={r} size="sm" variant={range === r ? "default" : "outline"} onClick={() => setRange(r)}>
              {r === "today" ? "Today" : r === "7d" ? "7 days" : "30 days"}
            </Button>
          ))}
          <Button size="sm" variant="ghost" onClick={load} aria-label="Refresh"><RefreshCw className="w-4 h-4" /></Button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard title="Calls" value={stats.total} subtitle={`${stats.answered} completed`} icon={<PhoneIncoming className="w-5 h-5" />} />
        <StatCard title="Hot leads" value={stats.hot} icon={<Flame className="w-5 h-5" />} />
        <StatCard title="Visits booked" value={stats.booked} subtitle="incl. measurements" icon={<CalendarCheck className="w-5 h-5" />} />
        <StatCard title="WhatsApp sent" value={stats.whatsapp} subtitle={`of ${stats.answered} completed`} icon={<MessageCircle className="w-5 h-5" />} />
      </div>

      {stats.byOutcome.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {stats.byOutcome.map(([k, n]) => (
            <Badge key={k} variant="outline">{OUTCOME_LABEL[k] ?? k}: {n}</Badge>
          ))}
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
      ) : calls.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-muted-foreground">No AI calls in this period yet.</CardContent></Card>
      ) : (
        <div className="space-y-2">
          {calls.map(c => (
            <Card key={c.id}>
              <CardContent className="p-3">
                <button className="w-full text-left" onClick={() => setOpen(open === c.id ? null : c.id)}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{c.caller_name || "Unknown caller"}</span>
                    <span className="text-sm text-muted-foreground">{c.caller_phone}</span>
                    {c.call_type && <Badge variant="secondary">{OUTCOME_LABEL[c.call_type] ?? c.call_type}</Badge>}
                    {c.lead_temperature && <Badge variant="outline" className={tempClass[c.lead_temperature]}>{c.lead_temperature}</Badge>}
                    {c.status !== "completed" && <Badge variant="outline">{c.status ?? "in progress"}</Badge>}
                    <span className="ml-auto text-xs text-muted-foreground">{time(c.created_at)} · {mins(c.duration_seconds)}</span>
                  </div>
                  {(c.products_interested || c.staff_note) && (
                    <p className="text-sm mt-1 text-muted-foreground line-clamp-1">
                      {[c.products_interested, c.staff_note].filter(Boolean).join(" · ")}
                    </p>
                  )}
                </button>
                {open === c.id && (
                  <div className="mt-3 space-y-2 text-sm border-t pt-3">
                    <div className="grid sm:grid-cols-2 gap-x-6 gap-y-1">
                      {c.area && <p><span className="text-muted-foreground">Area:</span> {c.area}</p>}
                      {c.budget && <p><span className="text-muted-foreground">Budget:</span> {c.budget}</p>}
                      {c.visit_date_time && <p><span className="text-muted-foreground">Visit:</span> {c.visit_date_time}</p>}
                      <p>
                        <span className="text-muted-foreground">WhatsApp:</span>{" "}
                        {c.whatsapp_sent_at ? `sent ${time(c.whatsapp_sent_at)}` : c.whatsapp_error ? `not sent (${c.whatsapp_error})` : "–"}
                      </p>
                      <p><span className="text-muted-foreground">Lead:</span> {c.lead_id ? "linked in CRM" : "not created"}</p>
                    </div>
                    {c.summary && <p className="whitespace-pre-wrap">{c.summary}</p>}
                    {c.recording_url && <audio controls preload="none" src={c.recording_url} className="w-full" />}
                    {c.transcript && (
                      <details>
                        <summary className="cursor-pointer text-muted-foreground">Transcript</summary>
                        <pre className="whitespace-pre-wrap text-xs bg-muted p-2 rounded mt-1 max-h-80 overflow-auto">{c.transcript}</pre>
                      </details>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

export default AdminAiCalls;
