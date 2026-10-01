import { describe, it, expect } from "vitest";
import { nairaToKobo, koboToNaira, orderTotalKobo, lineTotalKobo } from "../src/index.js";

describe("money", () => {
  it("converts naira to kobo as integers", () => {
    expect(nairaToKobo(10)).toBe(1000);
    expect(nairaToKobo(1.5)).toBe(150);
    expect(nairaToKobo(0)).toBe(0);
  });

  it("rounds to the nearest kobo (no float drift)", () => {
    expect(nairaToKobo(99.999)).toBe(10000);
    expect(nairaToKobo(0.1 + 0.2)).toBe(30);
  });

  it("converts kobo back to naira", () => {
    expect(koboToNaira(1000)).toBe(10);
    expect(koboToNaira(150)).toBe(1.5);
  });
});

describe("order totals", () => {
  it("computes a line total", () => {
    expect(lineTotalKobo(45000, 3)).toBe(135000);
  });

  it("sums an order", () => {
    const lines = [
      { unit_price_kobo: 45000, qty: 3 },
      { unit_price_kobo: 1000, qty: 2 },
    ];
    expect(orderTotalKobo(lines)).toBe(137000);
  });

  it("is zero for an empty order", () => {
    expect(orderTotalKobo([])).toBe(0);
  });
});
