import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync("supabase/functions/queue-alerts/index.ts", "utf8");
const helper = source.match(/function isAuthorized\(req: Request\): boolean \{([\s\S]*?)\n\}/)?.[1];
if (!helper) throw new Error("Queue alerts authorization helper is missing");
const authorize = new Function("req", "INTERNAL_SECRET", helper) as (req: Request, secret: string) => boolean;
const request = (headers: Record<string, string> = {}) => new Request("https://example.test", { headers });

describe("queue alerts authorization", () => {
  it("rejects requests without authentication", () => {
    expect(authorize(request(), "test-only-secret")).toBe(false);
  });
  it("accepts the existing internal-secret header", () => {
    expect(authorize(request({ "x-internal-secret": "test-only-secret" }), "test-only-secret")).toBe(true);
  });
  it("accepts the matching bearer token", () => {
    expect(authorize(request({ authorization: "Bearer test-only-secret" }), "test-only-secret")).toBe(true);
  });
  it("rejects incorrect credentials", () => {
    expect(authorize(request({ authorization: "Bearer incorrect", "x-internal-secret": "incorrect" }), "test-only-secret")).toBe(false);
  });
  it("rejects all callers when the configured secret is absent", () => {
    expect(authorize(request({ authorization: "Bearer " }), "")).toBe(false);
  });
});