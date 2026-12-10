import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { useVisitProgress } from "@/hooks/useVisitProgress";
import { monthStartOf } from "@/lib/visitTargets";
import { toast } from "@/lib/toast";

// Admin huddle view: visits booked against each salesperson's monthly target.
const VisitTargets = () => {
  const [monthValue, setMonthValue] = useState(() => monthStartOf(new Date()).slice(0, 7));
  const monthStart = `${monthValue}-01`;
  const { rows, loading, error, saveTarget, resetToAuto } = useVisitProgress(monthStart, "all");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  // Keep the target inputs in step with what is saved.
  useEffect(() => {
    setDrafts(Object.fromEntries(rows.map(r => [r.user_id, r.target > 0 ? String(r.target) : ""])));
  }, [rows]);

  const totals = useMemo(
    () =>
      rows.reduce(
        (t, r) => ({ target: t.target + r.target, booked: t.booked + r.booked, quotes: t.quotes + r.quotes }),
        { target: 0, booked: 0, quotes: 0 },
      ),
    [rows],
  );

  const resetAuto = async (userId: string) => {
    setBusy(userId);
    const err = await resetToAuto(userId);
    setBusy(null);
    if (err) toast.error(err);
    else toast.success("Back to the automatic target");
  };

  const save = async (userId: string) => {
    const n = Number(drafts[userId]);
    if (!Number.isInteger(n) || n < 0) {
      toast.error("Enter a whole number of visits (0 or more)");
      return;
    }
    setBusy(userId);
    const err = await saveTarget(userId, n);
    setBusy(null);
    if (err) toast.error(err);
    else toast.success("Target saved");
  };

  return (
    <div className="max-w-4xl mx-auto p-4 space-y-4">
      <header className="flex flex-wrap items-end gap-3">
        <div className="flex-1">
          <h1 className="text-xl font-bold">Visits against target</h1>
          <p className="text-sm text-muted-foreground">
            Targets are set automatically: 30% of the leads assigned in the month, rounded up, never below 2. Set one by hand to override it.
          </p>
        </div>
        <label className="flex flex-col text-xs text-muted-foreground">
          Month
          <input
            type="month"
            className="h-9 rounded-md border border-input bg-background px-3 text-sm text-foreground"
            value={monthValue}
            onChange={e => e.target.value && setMonthValue(e.target.value)}
          />
        </label>
      </header>

      <div className="grid grid-cols-3 gap-3 text-center">
        <div className="p-3 border border-border rounded-lg"><div className="text-xs text-muted-foreground">Target</div><div className="text-xl font-bold">{totals.target}</div></div>
        <div className="p-3 border border-border rounded-lg"><div className="text-xs text-muted-foreground">Visits booked</div><div className="text-xl font-bold">{totals.booked}</div></div>
        <div className="p-3 border border-border rounded-lg"><div className="text-xs text-muted-foreground">Quotes sent</div><div className="text-xl font-bold">{totals.quotes}</div></div>
      </div>

      {error && <div className="text-sm text-destructive">{error}</div>}
      {loading && <div className="text-sm text-muted-foreground">Loading…</div>}
      {!loading && rows.length === 0 && (
        <div className="p-6 text-center text-muted-foreground border border-dashed border-border rounded-lg">
          No salespeople yet.
        </div>
      )}

      <ul className="space-y-2">
        {rows.map(r => (
          <li key={r.user_id} className="p-3 border border-border rounded-lg bg-card space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-[10rem]">
                <div className="font-medium">{r.name}</div>
                <div className="text-xs text-muted-foreground">
                  {r.booked} visits booked · {r.quotes} quotes · {r.target > 0 ? `${r.pct}% of target` : "no target set"}
                  {" · "}
                  <span className={r.source === "manual" ? "text-amber-600" : ""}>{r.source === "manual" ? "manual override" : "automatic"}</span>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                {r.source === "manual" ? "Override" : "Target"}
                <input
                  type="number"
                  min={0}
                  className="h-9 w-24 rounded-md border border-input bg-background px-2 text-sm text-foreground"
                  value={drafts[r.user_id] ?? ""}
                  onChange={e => setDrafts(d => ({ ...d, [r.user_id]: e.target.value }))}
                />
              </label>
              <Button size="sm" disabled={busy === r.user_id} onClick={() => save(r.user_id)}>
                Save override
              </Button>
              {r.source === "manual" && (
                <Button size="sm" variant="outline" disabled={busy === r.user_id} onClick={() => resetAuto(r.user_id)}>
                  Use automatic
                </Button>
              )}
            </div>
            {r.target > 0 && (
              <div className="h-2 rounded-full bg-muted overflow-hidden">
                <div
                  className={`h-full ${r.pct >= 100 ? "bg-emerald-500" : r.pct >= 50 ? "bg-primary" : "bg-amber-500"}`}
                  style={{ width: `${r.pct}%` }}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};

export default VisitTargets;
