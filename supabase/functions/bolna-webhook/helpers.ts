// Pure helpers for the Bolna post-call webhook, kept separate so they can be unit tested.

// deno-lint-ignore no-explicit-any
type Json = any;

/** Bolna statuses after which the call is over. Only "completed" calls create leads and WhatsApp messages. */
export const FINAL_STATUSES = new Set([
  "completed", "call-disconnected", "no-answer", "busy", "failed", "canceled", "cancelled", "stopped", "error", "balance-low",
]);

export const CALL_TYPES = ["enquiry", "visit_booked", "measurement_booked", "callback", "complaint", "other"] as const;
export type CallType = typeof CALL_TYPES[number];

const str = (v: unknown, max = 2000): string | null => {
  if (v === null || v === undefined) return null;
  const s = (Array.isArray(v) ? v.join(", ") : String(v)).trim();
  return s ? s.slice(0, max) : null;
};

/** extracted_data may arrive as an object, a JSON string, or a string wrapped in ```json fences. */
export function parseExtracted(raw: unknown): Record<string, Json> {
  if (!raw) return {};
  if (typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, Json>;
  if (typeof raw === "string") {
    const cleaned = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    try {
      const parsed = JSON.parse(cleaned);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function normalizeCallType(v: unknown): CallType {
  const s = String(v ?? "").toLowerCase().trim().replace(/[\s-]+/g, "_");
  return (CALL_TYPES as readonly string[]).includes(s) ? (s as CallType) : (s ? "other" : "enquiry");
}

function normalizeTemperature(v: unknown): string | null {
  const s = String(v ?? "").toLowerCase();
  if (s.includes("hot")) return "hot";
  if (s.includes("warm")) return "warm";
  if (s.includes("cold")) return "cold";
  return null;
}

function transcriptText(v: unknown): string | null {
  if (!v) return null;
  if (typeof v === "string") return v.slice(0, 50000);
  if (Array.isArray(v)) {
    return v.map((t: Json) => `${t?.role ?? t?.speaker ?? ""}: ${t?.content ?? t?.text ?? ""}`).join("\n").slice(0, 50000);
  }
  return null;
}

export interface ParsedCall {
  execution_id: string;
  agent_id: string | null;
  status: string | null;
  direction: string | null;
  caller_phone: string | null;
  called_number: string | null;
  started_at: string | null;
  duration_seconds: number | null;
  recording_url: string | null;
  transcript: string | null;
  summary: string | null;
  call_type: CallType;
  lead_temperature: string | null;
  caller_name: string | null;
  area: string | null;
  products_interested: string | null;
  budget: string | null;
  visit_date_time: string | null;
  customer_summary: string | null;
  staff_note: string | null;
  extracted: Record<string, Json>;
  cost: number | null;
}

/** Map a Bolna execution payload to our ai_calls row. Returns null when there is no execution id. */
export function parseBolnaPayload(p: Json): ParsedCall | null {
  if (!p || typeof p !== "object") return null;
  const execution_id = str(p.id ?? p.execution_id ?? p.run_id, 200);
  if (!execution_id) return null;

  const tel = p.telephony_data ?? {};
  const direction = str(tel.call_type ?? p.call_type, 20)?.toLowerCase() ?? null;
  const from = str(tel.from_number ?? p.from_number ?? p.user_number, 30);
  const to = str(tel.to_number ?? p.to_number ?? p.agent_number, 30);
  // For inbound calls the customer is the caller; for outbound calls (follow-ups) it is the number dialled.
  const caller_phone = direction === "outbound" ? to : from;
  const called_number = direction === "outbound" ? from : to;

  const x = parseExtracted(p.extracted_data);
  const durationRaw = tel.duration ?? p.conversation_duration ?? p.conversation_time;
  const duration = durationRaw === undefined || durationRaw === null ? null : Math.round(Number(durationRaw));
  const costRaw = p.total_cost ?? null;

  return {
    execution_id,
    agent_id: str(p.agent_id, 100),
    status: str(p.status ?? p.smart_status, 40)?.toLowerCase() ?? null,
    direction,
    caller_phone,
    called_number,
    started_at: str(p.created_at ?? p.initiated_at, 40),
    duration_seconds: Number.isFinite(duration) ? duration : null,
    recording_url: str(tel.recording_url ?? p.recording_url, 1000),
    transcript: transcriptText(p.transcript),
    summary: str(p.summary, 4000),
    call_type: normalizeCallType(x.call_type),
    lead_temperature: normalizeTemperature(x.lead_temperature),
    caller_name: str(x.caller_name ?? x.name, 80),
    area: str(x.area, 80),
    products_interested: str(x.products_interested ?? x.products, 300),
    budget: str(x.budget, 80),
    visit_date_time: str(x.visit_date_time, 80),
    customer_summary: str(x.summary_hinglish ?? x.customer_summary, 900),
    staff_note: str(x.staff_note, 500),
    extracted: x,
    cost: costRaw === null || !Number.isFinite(Number(costRaw)) ? null : Number(costRaw),
  };
}

/** Customer names from speech are unreliable; keep a short, title-cased first-name-ish value or fall back. */
export function displayName(name: string | null): string {
  const clean = (name ?? "").replace(/[^\p{L}\s.'-]/gu, " ").replace(/\s+/g, " ").trim();
  if (clean.length < 2 || /^(unknown|na|n\/a|none|customer|caller)$/i.test(clean)) return "Customer";
  return clean.split(" ").slice(0, 3).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ").slice(0, 60);
}

/** The block added to a lead's notes for each AI call. */
export function leadNote(c: ParsedCall, dateLabel: string): string {
  return [
    `[AI call ${dateLabel}] ${c.call_type.replace(/_/g, " ")}${c.lead_temperature ? ` · ${c.lead_temperature}` : ""}`,
    c.products_interested && `Interested in: ${c.products_interested}`,
    c.budget && `Budget: ${c.budget}`,
    c.area && `Area: ${c.area}`,
    c.visit_date_time && `Visit: ${c.visit_date_time}`,
    c.staff_note && `Note: ${c.staff_note}`,
    !c.staff_note && c.summary && `Summary: ${c.summary.slice(0, 400)}`,
  ].filter(Boolean).join("\n");
}

/** WhatsApp template variables must be single-line and non-empty. */
export function templateText(s: string | null, fallback: string, max = 700): string {
  const t = (s ?? "").replace(/\s*\n+\s*/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, max);
  return t || fallback;
}
