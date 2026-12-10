import { describe, expect, it } from "vitest";
import { autoTargetFor, computeVisitProgress, monthBounds, monthStartOf } from "../../supabase/functions/_shared/visit-targets";
import { dealActionsFor, isValidRescheduleDate, isValidSnoozeDate, recipientFor, salesItems, serviceItems, untouchedLeadItems, type QueueItem } from "../../supabase/functions/_shared/action-queue";

const today = "2026-12-10";
const now = Date.parse(`${today}T12:00:00+05:30`);
const item: QueueItem = { key: "sales:test", area: "sales", refId: "test", title: "Test", reason: "", ageDays: 2, escalated: true, value: 0, ownerId: "rep", route: "/leads/deals", actions: [] };

describe("queue alert rules", () => {
  it("uses 30 percent rounded up with a minimum of two visits", () => {
    expect([0, 1, 6, 7, 10, 11].map(autoTargetFor)).toEqual([2, 2, 2, 3, 3, 4]);
  });
  it("starts months at IST midnight", () => {
    expect(monthStartOf(new Date("2026-11-30T18:30:00Z"))).toBe("2026-12-01");
    expect(monthBounds("2026-12-01")).toMatchObject({ startIso: "2026-11-30T18:30:00.000Z", endIso: "2026-12-31T18:30:00.000Z" });
  });
  it("counts visits and quotes separately within the month", () => {
    expect(computeVisitProgress(["rep"], [{ user_id: "rep", target_visits: 2 }], [
      { changed_by_id: "rep", new_stage: "visit_booked", changed_at: "2026-12-02T00:00:00Z" },
      { changed_by_id: "rep", new_stage: "quote_sent", changed_at: "2026-12-03T00:00:00Z" },
      { changed_by_id: "rep", new_stage: "visit_booked", changed_at: "2026-12-31T18:30:00Z" },
    ], monthBounds("2026-12-01"))).toEqual([{ user_id: "rep", target: 2, booked: 1, quotes: 1, pct: 50 }]);
  });
  it("allows only the listed stage transitions", () => {
    expect(dealActionsFor("yes_received").map(a => a.key)).toEqual(["contacted", "visit_booked", "won", "lost", "snooze"]);
    expect(dealActionsFor("quote_sent").map(a => a.key)).toEqual(["negotiation", "won", "lost", "snooze"]);
    expect(dealActionsFor("won")).toEqual([]);
  });
  it("limits snoozes to one through three days ahead", () => {
    expect(["2026-12-10", "2026-12-11", "2026-12-13", "2026-12-14"].map(d => isValidSnoozeDate(d, today))).toEqual([false, true, true, false]);
  });
  it("limits rescheduling to one through seven days ahead", () => {
    expect(["2026-12-10", "2026-12-11", "2026-12-17", "2026-12-18"].map(d => isValidRescheduleDate(d, today))).toEqual([false, true, true, false]);
  });
  it("escalates sales items at two days overdue, not one", () => {
    const deal = { lead_id: "test", customer_name: "Test", value: 0, stage: "contacted" as const, stage_started_at: "2026-12-01T00:00:00Z", yes_received_at: "2026-12-01T00:00:00Z", next_step: "Visit", owner_id: "rep" };
    expect(salesItems([{ ...deal, next_step_due_date: "2026-12-09" }, { ...deal, next_step_due_date: "2026-12-08" }], today, now).map(i => i.escalated)).toEqual([false, true]);
  });
  it("routes sales to the owner and skips ownerless sales", () => {
    expect(recipientFor(item)).toEqual({ kind: "user", id: "rep" });
    expect(recipientFor({ ...item, ownerId: null })).toBeNull();
  });
  it("routes unassigned service work to the service head", () => {
    expect(recipientFor({ ...item, area: "service", ownerId: null })).toEqual({ kind: "role", id: "service_head" });
  });
  it("routes accounts work to accounts", () => {
    expect(recipientFor({ ...item, area: "accounts", ownerId: null })).toEqual({ kind: "role", id: "accounts" });
  });
  it("excludes completed service jobs", () => {
    expect(serviceItems([{ id: "job", customer_name: "Test", date_to_attend: "2026-12-01", assigned_agent: null, status: "completed", value: 0 }], today)).toEqual([]);
  });
  it("prompts untouched leads after three days and escalates after five", () => {
    const lead = { id: "lead", customer_name: "Test", value: 0, status: "new", created_at: null, ownerId: "rep" };
    expect(untouchedLeadItems([2, 3, 5].map(days => ({ ...lead, last_follow_up: new Date(now - days * 86400000).toISOString() })), new Set(), now).map(i => i.escalated)).toEqual([false, true]);
  });
});