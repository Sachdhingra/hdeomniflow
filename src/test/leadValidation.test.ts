import { describe, it, expect } from "vitest";
import { parseLeadValue, friendlyLeadError } from "@/lib/leadValidation";

describe("parseLeadValue", () => {
  it.each(["", "0", "00", "-5", "abc", " ", null, undefined, 0, -1, NaN])("rejects %p", (v) => {
    expect(parseLeadValue(v as any)).toBeNull();
  });

  it("accepts positive numbers and rounds to whole rupees", () => {
    expect(parseLeadValue("85000")).toBe(85000);
    expect(parseLeadValue("85,000")).toBe(85000);
    expect(parseLeadValue(1200.4)).toBe(1200);
  });
});

describe("friendlyLeadError", () => {
  it("maps trigger messages to readable text", () => {
    expect(friendlyLeadError({ message: "Next follow-up date and time are required for this stage" }))
      .toBe("Set a next follow-up date and time first");
    expect(friendlyLeadError({ message: "A reason is required when marking a lead as lost" }))
      .toBe("Please add a reason for losing this lead");
    expect(friendlyLeadError({ message: "Lead value must be greater than ₹0 (x)" }))
      .toContain("Lead value");
  });
});
