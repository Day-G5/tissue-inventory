// Pure money/quantity math for orders. Kept free of I/O so it is easy to test
// and shared by the desktop (cart totals) and anywhere else that needs it.

export function lineTotalKobo(unitPriceKobo: number, qty: number): number {
  return unitPriceKobo * qty;
}

export function orderTotalKobo(
  lines: { unit_price_kobo: number; qty: number }[],
): number {
  return lines.reduce((sum, l) => sum + l.unit_price_kobo * l.qty, 0);
}
