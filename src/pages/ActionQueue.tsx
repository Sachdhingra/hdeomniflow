import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CalendarClock, ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useActionQueue, todayIst } from "@/hooks/useActionQueue";
import {
  isValidRescheduleDate,
  isValidSnoozeDate,
  type DealOutcome,
  type QueueArea,
  type QueueAction,
  type QueueItem,
} from "@/lib/actionQueue";
import { toast } from "@/lib/toast";

const AREA_LABEL: Record<QueueArea, string> = { sales: "Sales", service: "Service", accounts: "Accounts" };
const inr = (n: number) => (n > 0 ? `₹${Math.round(n).toLocaleString("en-IN")}` : "");

// Days from today as a YYYY-MM-DD string, in IST.
function addDaysIst(days: number) {
  const base = Date.parse(`${todayIst()}T00:00:00+05:30`);
  return new Date(base + days * 86_400_000).toISOString().slice(0, 10);
}

// One queue row. Buttons that need a note or a date open a small inline form; nothing
// is cleared locally, the row only goes away after the server confirms and the queue reloads.
function Row({
  item,
  owner,
  onDeal,
  onReschedule,
}: {
  item: QueueItem;
  owner?: string;
  onDeal: (item: QueueItem, action: QueueAction, note?: string, date?: string) => Promise<void>;
  onReschedule: (item: QueueItem, date: string, note?: string) => Promise<void>;
}) {
  const [open, setOpen] = useState<QueueAction | null>(null);
  const [text, setText] = useState("");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);

  const today = todayIst();
  const submitForm = async (action: QueueAction) => {
    setBusy(true);
    try {
      if (action.needs === "note" && text.trim().length < 3) {
        toast.error("Give a short reason (at least 3 letters)");
        return;
      }
      if (action.needs === "date") {
        const valid = action.key === "reschedule" ? isValidRescheduleDate(date, today) : isValidSnoozeDate(date, today);
        if (!valid) {
          toast.error(action.key === "reschedule" ? "Pick a day 1 to 7 days ahead" : "Pick a day 1 to 3 days ahead");
          return;
        }
      }
      if (action.key === "reschedule") await onReschedule(item, date, text);
      else await onDeal(item, action, text, date || undefined);
      setOpen(null);
      setText("");
      setDate("");
    } finally {
      setBusy(false);
    }
  };

  const run = async (action: QueueAction) => {
    if (action.route && !action.needs) return; // handled by the Link
    if (action.needs) {
      setOpen(action);
      return;
    }
    setBusy(true);
    try {
      await onDeal(item, action);
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="p-4 border border-border rounded-lg bg-card space-y-3">
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] uppercase tracking-wide text-muted-foreground">{AREA_LABEL[item.area]}</span>
            {item.escalated && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-destructive">
                <AlertTriangle className="w-3 h-3" /> Escalated
              </span>
            )}
          </div>
          <div className="font-semibold truncate">{item.title}</div>
          <div className="text-sm text-muted-foreground">{item.reason}</div>
          <div className="text-xs text-muted-foreground mt-0.5">
            {[owner, inr(item.value)].filter(Boolean).join(" · ")}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {item.actions.map(a =>
          a.route && !a.needs ? (
            <Link
              key={a.key}
              to={a.route}
              className={`inline-flex items-center h-8 px-3 rounded-md text-sm border ${a.tone === "primary" ? "bg-primary text-primary-foreground border-primary" : "border-border"}`}
            >
              {a.label}
            </Link>
          ) : (
            <Button
              key={a.key}
              size="sm"
              variant={a.tone === "danger" ? "destructive" : a.tone === "primary" ? "default" : "outline"}
              disabled={busy}
              onClick={() => run(a)}
            >
              {a.key === "snooze" || a.key === "reschedule" ? <CalendarClock className="w-3.5 h-3.5 mr-1" /> : null}
              {a.label}
            </Button>
          ),
        )}
      </div>

      {open && (
        <div className="grid gap-2 sm:grid-cols-[1fr_auto] items-end border-t border-border pt-3">
          {open.needs === "note" && (
            <input
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              placeholder="Reason (required)"
              value={text}
              onChange={e => setText(e.target.value)}
            />
          )}
          {open.needs === "date" && (
            <div className="flex flex-col gap-1">
              <label className="text-xs text-muted-foreground">
                {open.key === "reschedule" ? "New visit date (1 to 7 days ahead)" : "Come back on (1 to 3 days ahead)"}
              </label>
              <input
                type="date"
                className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                min={addDaysIst(1)}
                max={addDaysIst(open.key === "reschedule" ? 7 : 3)}
                value={date}
                onChange={e => setDate(e.target.value)}
              />
            </div>
          )}
          {open.key === "reschedule" && (
            <input
              className="h-9 rounded-md border border-input bg-background px-3 text-sm sm:col-span-2"
              placeholder="Why it slipped (optional)"
              value={text}
              onChange={e => setText(e.target.value)}
            />
          )}
          <div className="flex gap-2">
            <Button size="sm" disabled={busy} onClick={() => submitForm(open)}>
              Confirm
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

const ActionQueue = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const q = useActionQueue();
  const [area, setArea] = useState<QueueArea | "all">("all");
  const [escalatedOnly, setEscalatedOnly] = useState(false);

  const visible = useMemo(
    () => q.items.filter(i => (area === "all" || i.area === area) && (!escalatedOnly || i.escalated)),
    [q.items, area, escalatedOnly],
  );

  if (!user) return null;

  const onDeal: Parameters<typeof Row>[0]["onDeal"] = async (item, action, note, date) => {
    const err = await q.recordDealAction(item.refId, action.key as DealOutcome, note, date);
    if (err) toast.error(err);
    else toast.success("Saved");
  };
  const onReschedule: Parameters<typeof Row>[0]["onReschedule"] = async (item, date, note) => {
    const err = await q.rescheduleJob(item.refId, date, note);
    if (err) toast.error(err);
    else toast.success("Job rescheduled");
  };

  return (
    <div className="max-w-3xl mx-auto space-y-4 p-4">
      <header className="space-y-1">
        <h1 className="text-xl font-bold flex items-center gap-2">
          <ListChecks className="w-5 h-5" /> Action queue
        </h1>
        <p className="text-sm text-muted-foreground">
          What needs doing today, most urgent first. An item leaves the queue only when you record an outcome or the
          real record changes. Nothing can be dismissed without that.
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        {(["all", "sales", "service", "accounts"] as const).map(a => (
          <button
            key={a}
            onClick={() => setArea(a)}
            className={`h-8 px-3 rounded-full border ${area === a ? "bg-primary text-primary-foreground border-primary" : "border-border"}`}
          >
            {a === "all" ? `All (${q.summary.total})` : `${AREA_LABEL[a]} (${q.summary.byArea[a]})`}
          </button>
        ))}
        <label className="ml-auto inline-flex items-center gap-2 text-muted-foreground">
          <input type="checkbox" checked={escalatedOnly} onChange={e => setEscalatedOnly(e.target.checked)} />
          Escalated only ({q.summary.escalated})
        </label>
      </div>

      {q.error && <div className="text-sm text-destructive">{q.error}</div>}
      {q.loading && <div className="text-sm text-muted-foreground">Loading…</div>}
      {!q.loading && !q.error && visible.length === 0 && (
        <div className="p-6 text-center text-muted-foreground border border-dashed border-border rounded-lg">
          Nothing waiting. Good work.
        </div>
      )}

      <ul className="space-y-3">
        {visible.map(item => (
          <Row
            key={item.key}
            item={item}
            owner={item.ownerId ? q.ownerNames[item.ownerId] : undefined}
            onDeal={onDeal}
            onReschedule={onReschedule}
          />
        ))}
      </ul>

      {q.qualify.length > 0 && (area === "all" || area === "sales") && !escalatedOnly && (
        <section className="space-y-2 pt-2">
          <h2 className="text-sm font-semibold">Leads to qualify</h2>
          <p className="text-xs text-muted-foreground">
            Working leads not in the pipeline yet. Mark a lead interested once the customer has said yes, and it moves into
            the queue with a next step.
          </p>
          <ul className="space-y-2">
            {q.qualify.map(l => (
              <li key={l.id} className="flex items-center gap-3 p-3 border border-border rounded-lg bg-card">
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate">{l.customer_name}</div>
                  <div className="text-xs text-muted-foreground">
                    {[l.status.replace("_", " "), l.value > 0 ? `₹${Math.round(l.value).toLocaleString("en-IN")}` : ""]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
                <Button
                  size="sm"
                  onClick={async () => {
                    const err = await q.openDeal(l.id);
                    if (err) toast.error(err);
                    else toast.success("Added to the pipeline");
                  }}
                >
                  Mark interested
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {isAdmin && (
        <p className="text-xs text-muted-foreground">
          Admin view: all owners. Escalated items are 2+ days late. Owners: {Object.keys(q.ownerNames).length}.
        </p>
      )}
    </div>
  );
};

export default ActionQueue;
