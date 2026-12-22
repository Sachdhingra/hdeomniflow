import { beforeEach, describe, expect, it, vi } from "vitest";

let header: Record<string, unknown> = {};
let stored: Record<string, unknown> = {};

vi.mock("@/lib/productLibrary", async () => {
  const actual = await vi.importActual<typeof import("@/lib/productLibrary")>("@/lib/productLibrary");
  const from = (table: string) => ({
    insert: (rows: Record<string, unknown>) => {
      if (table === "quotes") header = rows;
      return { select: () => ({ single: async () => ({ data: { id: "q1", quote_number: "HDE/1" }, error: null }) }) };
    },
    select: () => ({
      eq: () => ({
        single: async () => ({ data: stored, error: null }),
        order: async () => ({ data: [], error: null }),
      }),
    }),
  });
  return { ...actual, plDb: { from } };
});

import { EMPTY_META, loadQuote, saveQuote } from "@/lib/savedQuotes";
import { buildQuoteWorkbook } from "@/lib/quoteExcel";
import { buildQuotePdf } from "@/lib/quotePdf";
import { NO_SALESPERSON, QUOTE_ELITE_CARDS, QUOTE_SALESPEOPLE, matchesSalesperson, quoteSalesProblem } from "@/lib/quoteSales";

const line = {
  id: "1", product_id: null, variant_id: null, image_url: null, product_name: "Sofa", sku: "A",
  description: null, quantity: 1, unit_price: 11800, gst_percent: 18, discount_percent: 0,
};
const out = {
  customerName: "C", billingAddress: "", deliveryAddress: "", quoteNumber: "Q1", quoteDate: "22/12/2026",
  handlingCharges: 500, contactLine: "", salesperson: "Nisha", eliteTier: "super_elite" as const, eliteFee: 2100,
};

describe("salesperson and Elite card on quotes", () => {
  beforeEach(() => {
    header = {};
  });

  it("offers the six names and the three paid cards", () => {
    expect(QUOTE_SALESPEOPLE).toEqual(["Nisha", "Saurabh", "Shivam", "Amit", "Reena", "Sachin"]);
    expect(QUOTE_ELITE_CARDS.map((c) => c.fee)).toEqual([1200, 2100, 4100]);
  });

  it("needs a name, and ₹2 lakh of products for Prestige Elite", () => {
    expect(quoteSalesProblem(EMPTY_META, 500000)).toMatch(/salesperson/);
    expect(quoteSalesProblem({ salesperson: "Amit", eliteTier: null, eliteFee: 0 }, 100)).toBeNull();
    const prestige = { salesperson: "Amit", eliteTier: "prestige_elite" as const, eliteFee: 4100 };
    expect(quoteSalesProblem(prestige, 199999)).toMatch(/2,00,000/);
    expect(quoteSalesProblem(prestige, 200000)).toBeNull();
  });

  it("saves both and adds the card to the total, not to the GST figures", async () => {
    await saveQuote([line], { ...EMPTY_META, salesperson: "Reena", eliteTier: "elite", eliteFee: 1200, handlingCharges: 500 });
    expect(header).toMatchObject({ salesperson_name: "Reena", elite_tier: "elite", elite_fee: 1200, grand_total: 13500 });
    expect(header.subtotal).toBeCloseTo(10000, 2);
    expect(header.gst_total).toBeCloseTo(1800, 2);
  });

  it("No saves no card and no charge", async () => {
    await saveQuote([line], { ...EMPTY_META, salesperson: "Reena" });
    expect(header).toMatchObject({ elite_tier: null, elite_fee: 0, grand_total: 11800 });
  });

  it("reopens a saved quote with its name and card, and an older one with neither", async () => {
    stored = { id: "q1", status: "draft", salesperson_name: "Shivam", elite_tier: "elite", elite_fee: "1200.00" };
    expect((await loadQuote("q1")).meta).toMatchObject({ salesperson: "Shivam", eliteTier: "elite", eliteFee: 1200 });
    stored = { id: "q0", status: "sent", salesperson_name: null, elite_tier: null, elite_fee: 0 };
    expect((await loadQuote("q0")).meta).toMatchObject({ salesperson: "", eliteTier: null, eliteFee: 0 });
  });

  it("prints both on the PDF, with the card in the total", () => {
    const pdf = (m: Parameters<typeof buildQuotePdf>[1]) => {
      const doc = buildQuotePdf([line], m, { letterhead: null, images: [null] });
      return (doc as unknown as { internal: { pages: string[][] } }).internal.pages.flat().join("\n");
    };
    const text = pdf(out);
    expect(text).toContain("Salesperson: Nisha");
    expect(text).toContain("Super Elite card");
    expect(text).toContain("14,400.00");
    const none = pdf({ ...out, eliteTier: null, eliteFee: 0 });
    expect(none).not.toContain("Elite card");
    expect(none).toContain("12,300.00");
  });

  it("prints both on the Excel, inside the summed rows", async () => {
    const ws = (await buildQuoteWorkbook([line], out)).getWorksheet("Quote")!;
    expect(ws.getCell("H8").value).toContain("Salesperson : Nisha");
    // One 8-row product block (11-18), handling (19-20), card (21), total (22).
    expect(ws.getCell("D21").value).toBe("SUPER ELITE CARD (INCLUDING GST)");
    expect(ws.getCell("K21").value).toBe(2100);
    expect(ws.getCell("K22").value).toMatchObject({ formula: "SUM(K11:K21)" });
  });

  it("filters by salesperson", () => {
    expect(matchesSalesperson("Nisha", "all")).toBe(true);
    expect(matchesSalesperson("Nisha", "Nisha")).toBe(true);
    expect(matchesSalesperson("Nisha", "Amit")).toBe(false);
    expect(matchesSalesperson(null, NO_SALESPERSON)).toBe(true);
    expect(matchesSalesperson(null, "Amit")).toBe(false);
  });
});
