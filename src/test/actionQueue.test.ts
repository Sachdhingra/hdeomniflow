import { describe, it, expect } from "vitest";
import {
  accountsItems,
  dealActionsFor,
  isValidRescheduleDate,
  isValidSnoozeDate,
  rankQueue,
  salesItems,
  serviceItems,
  recipientFor,
  untouchedLeadItems,
  summarizeQueue,
  type DealLite,
} from "@/lib/actionQueue";

const TODAY = "2026-12-10";
const NOW = Date.parse("2026-12-10T06:00:00Z");
const daysAgoIso = (d: number) => new Date(NOW - d * 86_400_000).toISOString();

const deal = (over: Partial<DealLite> = {}): DealLite => ({
  lead_id: "L1",
  customer_name: "Asha",
  value: 50_000,
  stage: "contacted",
  stage_started_at: daysAgoIso(0),
  yes_received_at: daysAgoIso(5),
  next_step: "Book customer visit",
  next_step_due_date: TODAY,
  owner_id: "U1",
  ...over,
});

describe("sales items", () => {
  it("puts a deal whose next step is due today in the queue with age 0", () => {
    const [item] = salesItems([deal()], TODAY, NOW);
    expect(item.key).toBe("sales:L1");
    expect(item.ageDays).toBe(0);
    expect(item.reason).toBe("Book customer visit · due today");
    expect(item.escalated).toBe(false);
  });

  it("escalates a next step that is 2+ days overdue", () => {
    const [item] = salesItems([deal({ next_step_due_date: "2026-12-07" })], TODAY, NOW);
    expect(item.ageDays).toBe(3);
    expect(item.escalated).toBe(true);
    expect(item.reason).toContain("3 days overdue");
  });

  it("flags a yes-lead that has not been contacted within 24 hours", () => {
    const [item] = salesItems(
      [deal({ stage: "yes_received", next_step_due_date: null, yes_received_at: daysAgoIso(2) })],
      TODAY,
      NOW,
    );
    expect(item.reason).toContain("not contacted yet");
    expect(item.ageDays).toBe(2);
  });

  it("flags a quote that has been out 3+ days with no recorded answer", () => {
    const [item] = salesItems(
      [deal({ stage: "quote_sent", next_step_due_date: null, stage_started_at: daysAgoIso(4) })],
      TODAY,
      NOW,
    );
    expect(item.reason).toContain("Quote out 4 days");
  });

  it("ignores closed deals and deals with nothing due", () => {
    const items = salesItems(
      [
        deal({ lead_id: "W", stage: "won", next_step_due_date: "2026-12-01" }),
        deal({ lead_id: "F", next_step_due_date: "2026-12-20" }),
      ],
      TODAY,
      NOW,
    );
    expect(items).toEqual([]);
  });
});

describe("deal outcomes (no bypass)", () => {
  it("offers only the moves the stage rules allow", () => {
    const keys = (stage: Parameters<typeof dealActionsFor>[0]) => dealActionsFor(stage).map(a => a.key);
    expect(keys("yes_received")).toEqual(["contacted", "visit_booked", "won", "lost", "snooze"]);
    expect(keys("quote_sent")).toEqual(["negotiation", "won", "lost", "snooze"]);
    expect(keys("won")).toEqual([]);
  });

  it("requires a reason to mark a deal lost and a date to snooze it", () => {
    const actions = dealActionsFor("contacted");
    expect(actions.find(a => a.key === "lost")?.needs).toBe("note");
    expect(actions.find(a => a.key === "snooze")?.needs).toBe("date");
  });

  it("accepts a snooze only for 1 to 3 days ahead", () => {
    expect(isValidSnoozeDate("2026-12-11", TODAY)).toBe(true);
    expect(isValidSnoozeDate("2026-12-13", TODAY)).toBe(true);
    expect(isValidSnoozeDate("2026-12-14", TODAY)).toBe(false);
    expect(isValidSnoozeDate(TODAY, TODAY)).toBe(false);
  });
});

describe("service items", () => {
  const job = (over: Partial<Parameters<typeof serviceItems>[0][number]> = {}) => ({
    id: "J1",
    customer_name: "Ravi",
    date_to_attend: "2026-12-05",
    assigned_agent: "A1",
    status: "pending",
    value: 1000,
    ...over,
  });

  it("asks for an agent on an unassigned job that is due", () => {
    const [item] = serviceItems([job({ assigned_agent: null, date_to_attend: TODAY })], TODAY);
    expect(item.reason).toBe("No agent assigned · due today");
    expect(item.actions.map(a => a.key)).toEqual(["open"]);
    expect(item.actions[0].label).toBe("Assign agent");
  });

  it("lets an assigned overdue job be rescheduled but not marked done from the queue", () => {
    const [item] = serviceItems([job()], TODAY);
    expect(item.ageDays).toBe(5);
    expect(item.escalated).toBe(true);
    expect(item.actions.map(a => a.key)).toEqual(["open", "reschedule"]);
  });

  it("skips completed jobs and jobs not yet due", () => {
    expect(serviceItems([job({ status: "completed" }), job({ id: "J2", date_to_attend: "2026-12-20" })], TODAY)).toEqual([]);
  });

  it("limits a reschedule to 1 to 7 days ahead", () => {
    expect(isValidRescheduleDate("2026-12-17", TODAY)).toBe(true);
    expect(isValidRescheduleDate("2026-12-18", TODAY)).toBe(false);
    expect(isValidRescheduleDate(TODAY, TODAY)).toBe(false);
  });
});

describe("accounts items", () => {
  it("lists every pending service approval and card bill with its wait", () => {
    const items = accountsItems(
      [{ id: "S1", customer_name: "Meera", value: 20000, completed_at: daysAgoIso(3), updated_at: null }],
      [{ id: "B1", bill_reference: "CB-9", net_bill_amount: 4500, created_at: daysAgoIso(1) }],
      NOW,
    );
    expect(items.map(i => i.key)).toEqual(["accounts:job:S1", "accounts:bill:B1"]);
    expect(items[0].escalated).toBe(true);
    expect(items[1].title).toBe("Bill CB-9");
    expect(items[1].escalated).toBe(false);
  });
});

describe("ranking and summary", () => {
  it("puts escalated items first, then longest wait, then biggest value", () => {
    const items = [
      ...salesItems([deal({ lead_id: "a", next_step_due_date: TODAY, value: 900_000 })], TODAY, NOW),
      ...salesItems([deal({ lead_id: "b", next_step_due_date: "2026-12-06", value: 10_000 })], TODAY, NOW),
      ...salesItems([deal({ lead_id: "c", next_step_due_date: "2026-12-07", value: 10_000 })], TODAY, NOW),
    ];
    const ranked = rankQueue(items).map(i => i.refId);
    expect(ranked).toEqual(["b", "c", "a"]);
  });

  it("summarizes totals, escalations and per-area counts", () => {
    const items = [
      ...salesItems([deal({ next_step_due_date: "2026-12-05" })], TODAY, NOW),
      ...accountsItems([], [{ id: "B1", bill_reference: null, net_bill_amount: 1, created_at: daysAgoIso(0) }], NOW),
    ];
    expect(summarizeQueue(items)).toEqual({ total: 2, escalated: 1, byArea: { sales: 1, service: 0, accounts: 1 } });
  });
});

describe("untouched leads", () => {
  const lead = (over: Partial<Parameters<typeof untouchedLeadItems>[0][number]> = {}) => ({
    id: "N1",
    customer_name: "Kiran",
    value: 30000,
    status: "new",
    last_follow_up: null,
    created_at: daysAgoIso(4),
    ownerId: "U1",
    ...over,
  });

  it("prompts a lead untouched for 3 days, and escalates it 2 days later", () => {
    const [item] = untouchedLeadItems([lead()], new Set(), NOW);
    expect(item.reason).toContain("No touch for 4 days");
    expect(item.ageDays).toBe(1);
    expect(item.escalated).toBe(false);
    expect(item.actions[0].key).toBe("open_deal");
    const [old] = untouchedLeadItems([lead({ last_follow_up: daysAgoIso(6) })], new Set(), NOW);
    expect(old.escalated).toBe(true);
  });

  it("ignores leads touched recently or already in the pipeline", () => {
    expect(untouchedLeadItems([lead({ last_follow_up: daysAgoIso(1) })], new Set(), NOW)).toEqual([]);
    expect(untouchedLeadItems([lead()], new Set(["N1"]), NOW)).toEqual([]);
  });
});

describe("who hears about an item", () => {
  const base = { id: "x", refId: "x", title: "t", reason: "r", ageDays: 3, escalated: true, value: 0, route: "/", actions: [] };
  it("sends sales items to the owner and drops ownerless leads", () => {
    expect(recipientFor({ ...base, key: "sales:1", area: "sales", ownerId: "U1" } as any)).toEqual({ kind: "user", id: "U1" });
    expect(recipientFor({ ...base, key: "sales:2", area: "sales", ownerId: null } as any)).toBeNull();
  });
  it("sends unassigned service jobs to the service head and approvals to accounts", () => {
    expect(recipientFor({ ...base, key: "service:1", area: "service", ownerId: null } as any)).toEqual({ kind: "role", id: "service_head" });
    expect(recipientFor({ ...base, key: "accounts:bill:1", area: "accounts", ownerId: null } as any)).toEqual({ kind: "role", id: "accounts" });
  });
});
