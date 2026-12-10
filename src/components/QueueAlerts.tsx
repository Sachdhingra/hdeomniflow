import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { todayIst, useActionQueue } from "@/hooks/useActionQueue";
import type { QueueItem } from "@/lib/actionQueue";

// In-app pop-up for work that has gone late. It appears when an escalated item shows up
// and comes back at most once per item per day. Dismissing it does NOT clear anything:
// the item stays in the action queue until it is actually handled.

const SEEN_KEY = "omni.queueAlerts.v1";
const POLL_MS = 5 * 60_000;

function loadSeen(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}");
  } catch {
    return {};
  }
}

function markSeen(keys: string[], day: string) {
  const seen = loadSeen();
  keys.forEach(k => (seen[k] = day));
  // Keep storage small: forget anything not from today.
  const trimmed = Object.fromEntries(Object.entries(seen).filter(([, d]) => d === day));
  localStorage.setItem(SEEN_KEY, JSON.stringify(trimmed));
}

const QueueAlerts = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { items, loading, reload } = useActionQueue();
  const [popup, setPopup] = useState<QueueItem[]>([]);
  // Items already shown this page visit, so a poll does not re-open the same pop-up.
  const announced = useRef<Set<string>>(new Set());

  // Re-check the queue on a timer while the app is open.
  useEffect(() => {
    if (!user) return;
    const id = window.setInterval(reload, POLL_MS);
    return () => window.clearInterval(id);
  }, [user, reload]);

  useEffect(() => {
    if (loading || !user) return;
    const day = todayIst();
    const seen = loadSeen();
    const fresh = items.filter(i => i.escalated && seen[i.key] !== day && !announced.current.has(i.key));
    if (fresh.length === 0) return;
    fresh.forEach(i => announced.current.add(i.key));
    setPopup(fresh);
  }, [items, loading, user]);

  const close = (openQueue: boolean) => {
    markSeen(popup.map(p => p.key), todayIst());
    setPopup([]);
    if (openQueue) navigate("/action-queue");
  };

  if (!user) return null;

  return (
    <Dialog open={popup.length > 0} onOpenChange={open => !open && close(false)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-destructive" /> {popup.length} item{popup.length === 1 ? "" : "s"} overdue
          </DialogTitle>
          <DialogDescription>
            These are 2 or more days late. They stay in your action queue until you handle them.
          </DialogDescription>
        </DialogHeader>
        <ul className="space-y-2 max-h-72 overflow-y-auto">
          {popup.slice(0, 6).map(i => (
            <li key={i.key} className="p-2 border border-border rounded-md">
              <div className="text-sm font-medium truncate">{i.title}</div>
              <div className="text-xs text-muted-foreground">{i.reason}</div>
            </li>
          ))}
        </ul>
        {popup.length > 6 && <p className="text-xs text-muted-foreground">+{popup.length - 6} more in the queue</p>}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => close(false)}>
            Later today
          </Button>
          <Button onClick={() => close(true)}>Open action queue</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default QueueAlerts;
