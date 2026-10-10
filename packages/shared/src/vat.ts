// VAT has been removed from the app: prices are flat. The cost price and the
// selling price are entered as final figures (any VAT is handled before entry),
// so the app adds nothing and breaks nothing out. These helpers are kept with a
// VAT-free shape so existing call sites and the dormant order columns
// (subtotal_ex_vat_kobo / vat_kobo) keep working without a migration.

export interface VatLine {
  unit_price_kobo: number; // flat selling price per bundle
  qty: number;
  vat_rate_bps?: number; // dormant; ignored
}

export interface VatTotals {
  subtotalExKobo: number; // == totalKobo (no VAT split)
  vatKobo: number; // always 0
  totalKobo: number;
}

/** Order totals: the total is simply the sum of the line totals. No VAT. */
export function orderVatTotals(lines: VatLine[]): VatTotals {
  const total = lines.reduce((sum, l) => sum + l.unit_price_kobo * l.qty, 0);
  return { subtotalExKobo: total, vatKobo: 0, totalKobo: total };
}
