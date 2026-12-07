export interface LineItem {
  id: string;
  description: string;
  qty: number;
  rate: number;
  /** Overrides the document tax rate when set (e.g. zero-rated items). */
  taxRate: number | null;
}

export type DiscountType = "percent" | "fixed";

export interface TotalsInput {
  lines: LineItem[];
  taxRate: number; // percent
  taxInclusive: boolean;
  discountType: DiscountType;
  discount: number;
  /** Number of decimal places used by the currency (0 for JPY, 2 for most, 3 for KWD). */
  decimals: number;
}

export interface Totals {
  subtotal: number; // before discount, excluding tax
  discount: number;
  taxable: number; // after discount, excluding tax
  taxByRate: { rate: number; amount: number }[];
  tax: number;
  total: number;
}

export const roundTo = (n: number, decimals: number) => {
  const f = 10 ** decimals;
  return Math.round((n + Number.EPSILON * Math.sign(n)) * f) / f;
};

const clean = (n: number) => (Number.isFinite(n) ? n : 0);

export function computeTotals(input: TotalsInput): Totals {
  const { taxInclusive, decimals } = input;
  const r = (n: number) => roundTo(n, decimals);

  // Amount each line contributes, as entered (net when tax is exclusive, gross when inclusive).
  const entered = input.lines.map((l) => ({
    amount: r(clean(l.qty) * clean(l.rate)),
    rate: clean(l.taxRate ?? input.taxRate),
  }));
  const enteredTotal = entered.reduce((s, l) => s + l.amount, 0);

  const discountRaw =
    input.discountType === "percent"
      ? (enteredTotal * Math.min(Math.max(clean(input.discount), 0), 100)) / 100
      : Math.min(Math.max(clean(input.discount), 0), enteredTotal);
  const discount = r(discountRaw);

  // Spread the discount across lines in proportion to their value so tax stays correct per rate.
  const groups = new Map<number, { net: number }>();
  let netBeforeDiscount = 0;
  for (const l of entered) {
    const share = enteredTotal === 0 ? 0 : (l.amount / enteredTotal) * discount;
    const afterDiscount = l.amount - share;
    const net = taxInclusive ? afterDiscount / (1 + l.rate / 100) : afterDiscount;
    const g = groups.get(l.rate) ?? { net: 0 };
    g.net += net;
    groups.set(l.rate, g);
    netBeforeDiscount += taxInclusive ? l.amount / (1 + l.rate / 100) : l.amount;
  }

  const taxByRate = [...groups.entries()]
    .map(([rate, g]) => ({ rate, amount: r((g.net * rate) / 100) }))
    .filter((t) => t.rate > 0 || t.amount > 0)
    .sort((a, b) => a.rate - b.rate);

  const tax = r(taxByRate.reduce((s, t) => s + t.amount, 0));
  const total = r(enteredTotal - discount + (taxInclusive ? 0 : tax));
  const taxable = r(total - tax);
  const subtotal = r(taxInclusive ? netBeforeDiscount : enteredTotal);

  return { subtotal, discount: r(subtotal - taxable), taxable, taxByRate, tax, total };
}

export function nextInvoiceNumber(previous: string): string {
  const m = /^(.*?)(\d+)$/.exec(previous.trim());
  if (!m) return previous ? `${previous}-2` : "INV-0001";
  const [, prefix, digits] = m;
  return `${prefix}${String(Number(digits) + 1).padStart(digits.length, "0")}`;
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function currencyDecimals(currency: string, locale = "en"): number {
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

export function formatMoney(amount: number, currency: string, locale?: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency }).format(amount);
  } catch {
    return amount.toFixed(2);
  }
}
