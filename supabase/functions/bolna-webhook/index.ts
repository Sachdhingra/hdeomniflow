// Receives post-call data from the Bolna AI phone agent ("Riya").
// Bolna calls this URL with the execution record each time a call's status changes:
//   https://<project>.supabase.co/functions/v1/bolna-webhook?token=<BOLNA_WEBHOOK_SECRET>
// Every update is saved to ai_calls. When a call completes (once per call):
//   1. the caller's lead is created, or the existing lead gets the call added to its notes,
//   2. the caller gets the call summary + showroom location on WhatsApp (approved Twilio template),
//   3. hot leads, visits, callbacks and complaints alert the showroom WhatsApp.
// Follow-ups after that are left to nurture-engine, like any other new lead.
import { createClient } from "npm:@supabase/supabase-js@2";
import { normalizeIndianPhone } from "../_shared/indian-phone.ts";
import { sendStaffAlertToPhone } from "../_shared/staff-whatsapp.ts";
import { categoryFromEnquiry } from "../website-lead/helpers.ts";
import { displayName, FINAL_STATUSES, leadNote, parseBolnaPayload, templateText } from "./helpers.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WEBHOOK_SECRET = Deno.env.get("BOLNA_WEBHOOK_SECRET") ?? "";
// Approved Twilio Content SID for the call summary. {{1}} = name, {{2}} = summary. Location is fixed text in the template.
const SUMMARY_TEMPLATE_SID = Deno.env.get("CALL_SUMMARY_TEMPLATE_SID") ?? "";
const SHOWROOM_WHATSAPP = Deno.env.get("AI_CALL_ALERT_WHATSAPP") || Deno.env.get("WEBSITE_LEAD_WHATSAPP") || "+919917233664";

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  // Bolna webhooks are not signed, so the URL carries a shared secret.
  const token = new URL(req.url).searchParams.get("token") ?? req.headers.get("x-webhook-secret") ?? "";
  if (!WEBHOOK_SECRET || !constantTimeEqual(token, WEBHOOK_SECRET)) return json({ error: "Unauthorized" }, 401);

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  const call = parseBolnaPayload(payload);
  if (!call) return json({ error: "No execution id" }, 400);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const phone = call.caller_phone ? normalizeIndianPhone(call.caller_phone) : "";

  const row = {
    provider: "bolna",
    ...call,
    caller_phone: phone || call.caller_phone,
    raw: payload,
    updated_at: new Date().toISOString(),
  };
  const { data: saved, error: saveErr } = await admin
    .from("ai_calls")
    .upsert(row, { onConflict: "execution_id" })
    .select("id, processed_at")
    .single();
  if (saveErr) {
    console.error("[bolna-webhook] save failed:", saveErr.message);
    return json({ error: "Save failed" }, 500);
  }

  if (call.status !== "completed" || saved.processed_at) {
    return json({ success: true, stored: true, final: FINAL_STATUSES.has(call.status ?? "") });
  }

  // Claim the call so a repeated webhook does not create a second lead or message.
  const { data: claimed } = await admin
    .from("ai_calls")
    .update({ processed_at: new Date().toISOString() })
    .eq("id", saved.id)
    .is("processed_at", null)
    .select("id")
    .maybeSingle();
  if (!claimed) return json({ success: true, duplicate: true });

  if (!phone) {
    console.warn("[bolna-webhook] no valid Indian caller number on", call.execution_id);
    return json({ success: true, lead: null });
  }

  const name = displayName(call.caller_name);
  const today = new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
  const note = leadNote(call, today);
  let leadId: string | null = null;

  try {
    const { data: existing } = await admin
      .from("leads")
      .select("id, notes, assigned_to, customer_name")
      .eq("customer_phone", phone)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existing) {
      leadId = existing.id;
      const update: Record<string, unknown> = {
        notes: `${existing.notes || ""}\n${note}`.trim(),
        last_activity_date: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      // A complaint or callback request needs a person, so keep automation from talking over it.
      if (call.call_type === "complaint" || call.call_type === "callback") update.needs_personal_call = true;
      const { error } = await admin.from("leads").update(update).eq("id", existing.id);
      if (error) throw error;
      if (existing.assigned_to) {
        await admin.from("notifications").insert({
          user_id: existing.assigned_to,
          type: "lead_assigned",
          message: `${existing.customer_name} called the AI line · ${call.call_type.replace(/_/g, " ")}${call.products_interested ? ` · ${call.products_interested}` : ""}`,
        });
      }
    } else if (call.call_type !== "complaint") {
      const { data: adminRole } = await admin
        .from("user_roles").select("user_id").eq("role", "admin").limit(1).maybeSingle();
      const creator = adminRole?.user_id;
      if (!creator) throw new Error("No admin user to own AI call leads");
      const { data: lead, error } = await admin
        .from("leads")
        .insert({
          customer_name: name,
          customer_phone: phone,
          category: categoryFromEnquiry(call.products_interested ?? "", call.summary ?? ""),
          value_in_rupees: 0,
          status: "new",
          source: "ai_call",
          source_type: "ai_call",
          notes: note,
          liked_product: call.products_interested,
          neighborhood: call.area,
          budget_range: call.budget,
          needs_personal_call: call.call_type === "callback",
          created_by: creator,
          updated_by: creator,
          last_activity_date: new Date().toISOString(),
        })
        .select("id")
        .single();
      if (error) throw error;
      leadId = lead.id;
    }
    if (leadId) await admin.from("ai_calls").update({ lead_id: leadId }).eq("id", saved.id);
  } catch (e) {
    console.error("[bolna-webhook] lead step failed:", e instanceof Error ? e.message : e);
  }

  // Summary + location to the caller. Business-initiated, so an approved template is required.
  let waError: string | null = null;
  if (!SUMMARY_TEMPLATE_SID) {
    waError = "CALL_SUMMARY_TEMPLATE_SID not set";
  } else {
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/send-whatsapp`, {
        method: "POST",
        headers: { Authorization: `Bearer ${SERVICE_ROLE_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          phone,
          lead_id: leadId,
          user_name: name,
          content_sid: SUMMARY_TEMPLATE_SID,
          content_variables: {
            "1": name === "Customer" ? "ji" : `${name} ji`,
            "2": templateText(call.customer_summary ?? call.summary, "Aapki enquiry hamari team ko mil gayi hai, hum jaldi aapse sampark karenge."),
          },
        }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out?.success) waError = String(out?.error ?? `HTTP ${res.status}`).slice(0, 500);
    } catch (e) {
      waError = e instanceof Error ? e.message : String(e);
    }
  }
  await admin.from("ai_calls").update(
    waError ? { whatsapp_error: waError } : { whatsapp_sent_at: new Date().toISOString(), whatsapp_error: null },
  ).eq("id", saved.id);

  // Tell the showroom about calls that need a person soon.
  const urgent = call.lead_temperature === "hot" ||
    ["visit_booked", "measurement_booked", "callback", "complaint"].includes(call.call_type);
  if (urgent) {
    try {
      await sendStaffAlertToPhone(admin, SHOWROOM_WHATSAPP, "Team", {
        type: "lead_assigned",
        title: `AI call: ${call.call_type.replace(/_/g, " ")}`,
        message: `${name} · ${phone}${call.products_interested ? ` · ${call.products_interested}` : ""}${call.visit_date_time ? ` · visit ${call.visit_date_time}` : ""}${call.staff_note ? `\n${call.staff_note}` : ""}`,
      });
    } catch (e) {
      console.error("[bolna-webhook] showroom alert failed:", e instanceof Error ? e.message : e);
    }
  }

  return json({ success: true, leadId, whatsapp: waError ? "skipped" : "sent" });
});
