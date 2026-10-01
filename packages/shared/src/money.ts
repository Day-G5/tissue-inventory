// Money is stored and transported as integer kobo (1 naira = 100 kobo).
// Never use floats for money in storage/transport; format only at the edge.

export const KOBO_PER_NAIRA = 100;

export function nairaToKobo(naira: number): number {
  return Math.round(naira * KOBO_PER_NAIRA);
}

export function koboToNaira(kobo: number): number {
  return kobo / KOBO_PER_NAIRA;
}

/** Format kobo as a naira string, e.g. 150000_00 -> "₦150,000.00". */
export function formatNaira(kobo: number, withDecimals = true): string {
  const naira = koboToNaira(kobo);
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    minimumFractionDigits: withDecimals ? 2 : 0,
    maximumFractionDigits: withDecimals ? 2 : 0,
  }).format(naira);
}
