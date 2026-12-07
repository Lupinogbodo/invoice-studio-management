import { describe, expect, it } from "vitest";
import { addDays, computeTotals, currencyDecimals, nextInvoiceNumber, type LineItem } from "./calc";

const line = (qty: number, rate: number, taxRate: number | null = null): LineItem => ({
  id: Math.random().toString(36),
  description: "x",
  qty,
  rate,
  taxRate,
});

const base = { taxRate: 0, taxInclusive: false, discountType: "percent" as const, discount: 0, decimals: 2 };

describe("computeTotals", () => {
  it("adds tax on top when exclusive", () => {
    const t = computeTotals({ ...base, taxRate: 7.5, lines: [line(2, 100), line(1, 50)] });
    expect(t.subtotal).toBe(250);
    expect(t.tax).toBe(18.75);
    expect(t.total).toBe(268.75);
  });

  it("extracts tax from an inclusive price", () => {
    const t = computeTotals({ ...base, taxRate: 20, taxInclusive: true, lines: [line(1, 120)] });
    expect(t.total).toBe(120);
    expect(t.tax).toBe(20);
    expect(t.subtotal).toBe(100);
  });

  it("applies a percentage discount before tax", () => {
    const t = computeTotals({ ...base, taxRate: 10, discount: 10, lines: [line(1, 200)] });
    expect(t.discount).toBe(20);
    expect(t.taxable).toBe(180);
    expect(t.tax).toBe(18);
    expect(t.total).toBe(198);
  });

  it("caps a fixed discount at the subtotal", () => {
    const t = computeTotals({ ...base, discountType: "fixed", discount: 999, lines: [line(1, 50)] });
    expect(t.total).toBe(0);
  });

  it("supports per-line tax overrides and groups by rate", () => {
    const t = computeTotals({ ...base, taxRate: 20, lines: [line(1, 100), line(1, 100, 0), line(1, 100, 5)] });
    expect(t.taxByRate).toEqual([
      { rate: 5, amount: 5 },
      { rate: 20, amount: 20 },
    ]);
    expect(t.total).toBe(325);
  });

  it("respects zero-decimal currencies", () => {
    const t = computeTotals({ ...base, decimals: 0, taxRate: 10, lines: [line(3, 333)] });
    expect(t.subtotal).toBe(999);
    expect(t.tax).toBe(100);
    expect(Number.isInteger(t.total)).toBe(true);
  });

  it("is safe with empty or invalid values", () => {
    const t = computeTotals({ ...base, taxRate: Number.NaN, lines: [line(Number.NaN, 5), line(2, Number.NaN)] });
    expect(t.total).toBe(0);
  });

  it("always satisfies taxable + tax = total", () => {
    for (const rate of [7.5, 15, 16, 19, 20]) {
      const t = computeTotals({ ...base, taxRate: rate, discount: 7, lines: [line(3, 19.99), line(7, 3.33), line(1, 0.99)] });
      expect(Math.round((t.taxable + t.tax) * 100)).toBe(Math.round(t.total * 100));
    }
  });
});

describe("helpers", () => {
  it("increments invoice numbers and keeps padding", () => {
    expect(nextInvoiceNumber("INV-0009")).toBe("INV-0010");
    expect(nextInvoiceNumber("2025/041")).toBe("2025/042");
    expect(nextInvoiceNumber("")).toBe("INV-0001");
  });
  it("adds days across month boundaries", () => {
    expect(addDays("2026-01-25", 14)).toBe("2026-02-08");
    expect(addDays("2026-12-25", 10)).toBe("2027-01-04");
  });
  it("reports currency decimals", () => {
    expect(currencyDecimals("JPY")).toBe(0);
    expect(currencyDecimals("USD")).toBe(2);
  });
});
