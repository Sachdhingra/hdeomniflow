import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("drizzle/migrations/0005_action_queue.sql", "utf8");

describe("supplied action-queue migration contracts", () => {
  it("references existing profiles with cascading deletion for the audit owner", () => {
    expect(sql).toContain("user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE");
    expect(sql).not.toContain("REFERENCES auth.users");
  });

  it("limits a sales snooze to one through three days ahead", () => {
    expect(sql).toMatch(/WHEN 'snooze' THEN[\s\S]*?p_next_date - v_today NOT BETWEEN 1 AND 3/);
  });

  it("caps sales snoozes at two within seven days", () => {
    expect(sql).toMatch(/area = 'sales' AND outcome = 'snooze'\s+AND created_at > now\(\) - interval '7 days'\) >= 2/);
  });

  it("limits a service reschedule to one through seven days ahead", () => {
    const serviceSql = sql.split("CREATE OR REPLACE FUNCTION public.reschedule_service_job(")[1];
    expect(serviceSql).toContain("p_next_date - v_today NOT BETWEEN 1 AND 7");
  });

  it("caps a service job at two reschedules", () => {
    expect(sql).toMatch(/area = 'service' AND outcome = 'reschedule'\) >= 2/);
  });

  it("revokes anonymous execution of each queue action", () => {
    for (const signature of [
      "record_deal_action(uuid, text, text, date)",
      "reschedule_service_job(uuid, date, text)",
      "open_lead_deal(uuid)",
    ]) {
      expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC, anon;`);
      expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO authenticated;`);
    }
  });
});