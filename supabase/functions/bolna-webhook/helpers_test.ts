import { assertEquals } from "jsr:@std/assert@1";
import { displayName, leadNote, parseBolnaPayload, parseExtracted, templateText } from "./helpers.ts";

const sample = {
  id: "exec-1",
  agent_id: "agent-1",
  status: "completed",
  summary: "Caller asked about storage beds.",
  transcript: "assistant: Namaste\nuser: bed chahiye",
  total_cost: 4.2,
  extracted_data: '```json\n{"caller_name":"rohit kumar","call_type":"Visit Booked","lead_temperature":"Hot lead","products_interested":["Eden V2 bed","mattress"],"summary_hinglish":"Aapne queen bed\\nke baare mein poocha."}\n```',
  telephony_data: { call_type: "inbound", from_number: "+919876543210", to_number: "+918000000000", duration: "182.6", recording_url: "https://x/rec.mp3" },
};

Deno.test("parses an inbound completed call", () => {
  const c = parseBolnaPayload(sample)!;
  assertEquals(c.execution_id, "exec-1");
  assertEquals(c.caller_phone, "+919876543210");
  assertEquals(c.called_number, "+918000000000");
  assertEquals(c.duration_seconds, 183);
  assertEquals(c.call_type, "visit_booked");
  assertEquals(c.lead_temperature, "hot");
  assertEquals(c.products_interested, "Eden V2 bed, mattress");
  assertEquals(c.cost, 4.2);
});

Deno.test("outbound call uses the dialled number as the customer", () => {
  const c = parseBolnaPayload({ ...sample, telephony_data: { ...sample.telephony_data, call_type: "outbound" } })!;
  assertEquals(c.caller_phone, "+918000000000");
});

Deno.test("missing id returns null; bad extraction is empty", () => {
  assertEquals(parseBolnaPayload({ status: "completed" }), null);
  assertEquals(parseExtracted("not json"), {});
  assertEquals(parseBolnaPayload({ id: "x" })!.call_type, "enquiry");
});

Deno.test("display name and template text", () => {
  assertEquals(displayName("rohit kumar"), "Rohit Kumar");
  assertEquals(displayName("unknown"), "Customer");
  assertEquals(templateText("a\n\nb", "x"), "a b");
  assertEquals(templateText("  ", "fallback"), "fallback");
});

Deno.test("lead note lists the useful fields", () => {
  const note = leadNote(parseBolnaPayload(sample)!, "2/12/2026");
  assertEquals(note.split("\n")[0], "[AI call 2/12/2026] visit booked · hot");
});
