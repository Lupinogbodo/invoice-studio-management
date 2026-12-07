export interface TaxPreset {
  country: string;
  label: string;
  rate: number;
  currency: string;
}

/**
 * Common standard consumption-tax rates. Rates change and many places have
 * thresholds, reduced rates or regional taxes, so these are starting points only.
 */
export const TAX_PRESETS: TaxPreset[] = [
  { country: "Australia", label: "GST", rate: 10, currency: "AUD" },
  { country: "Canada (federal)", label: "GST", rate: 5, currency: "CAD" },
  { country: "Egypt", label: "VAT", rate: 14, currency: "EGP" },
  { country: "France", label: "TVA", rate: 20, currency: "EUR" },
  { country: "Germany", label: "MwSt", rate: 19, currency: "EUR" },
  { country: "India", label: "GST", rate: 18, currency: "INR" },
  { country: "Kenya", label: "VAT", rate: 16, currency: "KES" },
  { country: "Nigeria", label: "VAT", rate: 7.5, currency: "NGN" },
  { country: "South Africa", label: "VAT", rate: 15, currency: "ZAR" },
  { country: "United Arab Emirates", label: "VAT", rate: 5, currency: "AED" },
  { country: "United Kingdom", label: "VAT", rate: 20, currency: "GBP" },
  { country: "United States", label: "Sales tax", rate: 0, currency: "USD" },
];

export const CURRENCIES = [
  "USD", "EUR", "GBP", "NGN", "GHS", "KES", "ZAR", "EGP", "MAD", "INR", "PKR", "BDT", "AED",
  "SAR", "TRY", "CAD", "AUD", "JPY", "CNY", "BRL", "MXN", "PHP", "IDR",
];

export const PAYMENT_TERMS = [
  { label: "Due on receipt", days: 0 },
  { label: "Net 7", days: 7 },
  { label: "Net 14", days: 14 },
  { label: "Net 30", days: 30 },
  { label: "Net 60", days: 60 },
];
