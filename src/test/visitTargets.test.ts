import { describe, it, expect } from "vitest";
import { autoTargetFor, computeVisitProgress, monthBounds, monthStartOf } from "@/lib/visitTargets";

describe("visit targets", () => {
  it("uses IST month boundaries", () => {
    const b = monthBounds("2026-12-01");
    expect(b.startMs).toBe(Date.parse("2026-12-01T00:00:00+05:30"));
    expect(b.endMs).toBe(Date.parse("2027-01-01T00:00:00+05:30"));
  });

  it("names the IST month for an instant near a month edge", () => {
    // 2026-11-30 20:00 UTC is already 1 December in India.
    expect(monthStartOf(new Date("2026-11-30T20:00:00Z"))).toBe("2026-12-01");
    expect(monthStartOf(new Date("2026-11-30T10:00:00Z"))).toBe("2026-11-01");
  });

  it("counts visits and quotes per person inside the month only", () => {
    const bounds = monthBounds("2026-12-01");
    const rows = computeVisitProgress(
      ["A", "B"],
      [{ user_id: "A", target_visits: 10 }],
      [
        { changed_by_id: "A", new_stage: "visit_booked", changed_at: "2026-12-03T05:00:00Z" },
        { changed_by_id: "A", new_stage: "visit_booked", changed_at: "2026-12-04T05:00:00Z" },
        { changed_by_id: "A", new_stage: "quote_sent", changed_at: "2026-12-05T05:00:00Z" },
        { changed_by_id: "A", new_stage: "visit_booked", changed_at: "2026-11-20T05:00:00Z" },
        { changed_by_id: "B", new_stage: "visit_booked", changed_at: "2026-12-06T05:00:00Z" },
        { changed_by_id: null, new_stage: "visit_booked", changed_at: "2026-12-06T05:00:00Z" },
      ],
      bounds,
    );
    const a = rows.find(r => r.user_id === "A")!;
    expect(a).toEqual({ user_id: "A", target: 10, booked: 2, quotes: 1, pct: 20 });
    const b = rows.find(r => r.user_id === "B")!;
    expect(b).toEqual({ user_id: "B", target: 0, booked: 1, quotes: 0, pct: 0 });
  });

  it("caps the percentage at 100", () => {
    const rows = computeVisitProgress(
      ["A"],
      [{ user_id: "A", target_visits: 1 }],
      [
        { changed_by_id: "A", new_stage: "visit_booked", changed_at: "2026-12-03T05:00:00Z" },
        { changed_by_id: "A", new_stage: "visit_booked", changed_at: "2026-12-04T05:00:00Z" },
      ],
      monthBounds("2026-12-01"),
    );
    expect(rows[0].pct).toBe(100);
  });
});

describe("automatic visit target", () => {
  it("is 30% of assigned leads, rounded up, never below 2", () => {
    expect(autoTargetFor(0)).toBe(2);
    expect(autoTargetFor(5)).toBe(2); // 1.5 -> floor of 2
    expect(autoTargetFor(10)).toBe(3); // exactly 3, no float drift
    expect(autoTargetFor(11)).toBe(4); // 3.3 -> 4
    expect(autoTargetFor(100)).toBe(30);
  });
});
