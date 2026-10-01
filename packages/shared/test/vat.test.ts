import { describe, it, expect } from "vitest";
import { vatKobo, inclusiveKobo, orderVatTotals, DEFAULT_VAT_BPS } from "../src/index.js";

describe("VAT", () => {
  it("defaults to 7.5%", () => {
    expect(DEFAULT_VAT_BPS).toBe(750);
  });

  it("computes 7.5% VAT, rounded to the kobo", () => {
    expect(vatKobo(100000)).toBe(7500);
    // Matches the price lists: Prince 1x48 ex 13,139 -> inc 14,124 (naira)
    expect(inclusiveKobo(1313900)).toBe(1313900 + 98543);
  });

  it("inclusive = ex + VAT", () => {
    expect(inclusiveKobo(100000)).toBe(107500);
  });

  it("sums order totals with per-line VAT", () => {
    const t = orderVatTotals([
      { unit_price_kobo: 100000, qty: 2, vat_rate_bps: 750 }, // ex 200000, vat 15000
      { unit_price_kobo: 50000, qty: 1, vat_rate_bps: 750 },  // ex 50000, vat 3750
    ]);
    expect(t.subtotalExKobo).toBe(250000);
    expect(t.vatKobo).toBe(18750);
    expect(t.totalKobo).toBe(268750);
  });

  it("handles a zero-rated line", () => {
    const t = orderVatTotals([{ unit_price_kobo: 100000, qty: 1, vat_rate_bps: 0 }]);
    expect(t.vatKobo).toBe(0);
    expect(t.totalKobo).toBe(100000);
  });
});
