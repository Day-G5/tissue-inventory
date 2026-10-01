import { DEFAULT_VAT_BPS } from "./constants.js";

/** VAT amount (kobo) on an ex-VAT amount, at a rate in basis points. */
export function vatKobo(exVatKobo: number, bps: number = DEFAULT_VAT_BPS): number {
  return Math.round((exVatKobo * bps) / 10000);
}

/** VAT-inclusive amount (kobo). */
export function inclusiveKobo(exVatKobo: number, bps: number = DEFAULT_VAT_BPS): number {
  return exVatKobo + vatKobo(exVatKobo, bps);
}

export interface VatLine {
  unit_price_kobo: number; // ex-VAT, per bundle
  qty: number;
  vat_rate_bps: number;
}

export interface VatTotals {
  subtotalExKobo: number;
  vatKobo: number;
  totalKobo: number; // inclusive
}

/** Order totals with per-line VAT (handles mixed rates). */
export function orderVatTotals(lines: VatLine[]): VatTotals {
  let subtotalEx = 0;
  let vat = 0;
  for (const l of lines) {
    const ex = l.unit_price_kobo * l.qty;
    subtotalEx += ex;
    vat += vatKobo(ex, l.vat_rate_bps);
  }
  return { subtotalExKobo: subtotalEx, vatKobo: vat, totalKobo: subtotalEx + vat };
}
