import { useMemo } from "react";
import { useVisitProgress } from "@/hooks/useVisitProgress";
import { monthStartOf } from "@/lib/visitTargets";

// The rep's own visits-against-target for the current IST month.
const VisitProgressCard = () => {
  const month = useMemo(() => monthStartOf(new Date()), []);
  const { rows, loading, error } = useVisitProgress(month, "me");
  const me = rows[0];
  const label = new Date(`${month}T00:00:00+05:30`).toLocaleString("en-IN", { month: "long", timeZone: "Asia/Kolkata" });

  return (
    <div className="p-4 border border-border rounded-lg bg-card space-y-2">
      <div className="flex items-baseline justify-between">
        <div className="text-sm font-semibold">Visits booked in {label}</div>
        <div className="text-xs text-muted-foreground">{me?.quotes ?? 0} quotes sent</div>
      </div>
      {error && <div className="text-xs text-destructive">{error}</div>}
      {loading && !me && <div className="text-xs text-muted-foreground">Loading…</div>}
      {me && (
        <>
          <div className="flex items-end gap-2">
            <span className="text-2xl font-bold">{me.booked}</span>
            <span className="text-sm text-muted-foreground mb-1">
              of {me.target > 0 ? me.target : "no target set"}
            </span>
          </div>
          {me.target > 0 && (
            <div className="h-2 rounded-full bg-muted overflow-hidden">
              <div className="h-full bg-primary transition-all" style={{ width: `${me.pct}%` }} />
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default VisitProgressCard;
