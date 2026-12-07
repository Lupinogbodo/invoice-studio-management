import { addDays, nextInvoiceNumber, type DiscountType, type LineItem } from "./calc";

export type DocKind = "invoice" | "quote";

export interface Party {
  name: string;
  address: string;
  email: string;
  taxId: string;
}

export interface Doc {
  id: string;
  kind: DocKind;
  number: string;
  issued: string;
  termsDays: number;
  currency: string;
  taxLabel: string;
  taxRate: number;
  taxInclusive: boolean;
  discountType: DiscountType;
  discount: number;
  from: Party;
  to: Party;
  logo: string | null;
  lines: LineItem[];
  notes: string;
  payment: string;
  accent: string;
  updatedAt: number;
}

export interface Persisted {
  current: Doc;
  saved: Doc[];
  /** Ids deleted on this device that the server has not been told about yet. */
  pendingDeletes?: string[];
}

const KEY = "invoice-studio:v1";

export const uid = () => Math.random().toString(36).slice(2, 10);
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const blankLine = (): LineItem => ({ id: uid(), description: "", qty: 1, rate: 0, taxRate: null });

export function blankDoc(prev?: Doc, kind: DocKind = "invoice"): Doc {
  const prefix = kind === "quote" ? "QUO-0001" : "INV-0001";
  return {
    id: uid(),
    kind,
    number: prev && prev.kind === kind ? nextInvoiceNumber(prev.number) : prefix,
    issued: today(),
    termsDays: prev?.termsDays ?? 14,
    currency: prev?.currency ?? "USD",
    taxLabel: prev?.taxLabel ?? "Tax",
    taxRate: prev?.taxRate ?? 0,
    taxInclusive: prev?.taxInclusive ?? false,
    discountType: "percent",
    discount: 0,
    from: prev?.from ?? { name: "", address: "", email: "", taxId: "" },
    to: { name: "", address: "", email: "", taxId: "" },
    logo: prev?.logo ?? null,
    lines: [blankLine()],
    notes: prev?.notes ?? "",
    payment: prev?.payment ?? "",
    accent: prev?.accent ?? "#1f6f54",
    updatedAt: Date.now(),
  };
}

export function load(): Persisted {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Persisted;
      if (parsed.current && Array.isArray(parsed.saved)) return parsed;
    }
  } catch {
    /* fall through to a fresh start */
  }
  return { current: blankDoc(), saved: [] };
}

export function save(state: Persisted): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    return false; // quota exceeded or storage disabled
  }
}

export function dueDate(doc: Doc): string {
  return addDays(doc.issued, doc.termsDays);
}

/** Shrink an uploaded logo so it fits comfortably in localStorage. */
export function resizeImage(file: File, maxSide = 360): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error("Canvas unavailable"));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("That file could not be read as an image."));
    };
    img.src = url;
  });
}

export function exportJson(state: Persisted): string {
  return JSON.stringify(state, null, 2);
}

export function importJson(text: string): Persisted {
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== "object" || !parsed.current || !Array.isArray(parsed.saved)) {
    throw new Error("This file does not look like an Invoice Studio backup.");
  }
  return parsed as Persisted;
}
