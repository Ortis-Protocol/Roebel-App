// Kasse (group fund): rules shared by /api/org-fund. Pure functions only (tested with node:test).

export type FundSource = "tickets" | "shop" | "dues" | "campaigns" | "manual";
export type FundKind = "income" | "expense";

export const INCOME_CATEGORIES = [
  "Mitgliedsbeiträge (bar)", "Spenden & Zuwendungen", "Fördermittel", "Veranstaltung", "Verkauf", "Sonstiges",
] as const;
export const EXPENSE_CATEGORIES = [
  "Material", "Miete & Räume", "Veranstaltung", "Gebühren & Versicherung", "Fahrtkosten", "Sonstiges",
] as const;

export type FundEntry = {
  id: string;
  source: FundSource;
  kind: FundKind;
  /** What reached the org: for sales the amount after our platform fee. */
  amount_cents: number;
  /** Sales only: what the buyer paid, and our fee. */
  gross_cents: number | null;
  fee_cents: number | null;
  category: string;
  title: string;
  /** YYYY-MM-DD, Berlin time. */
  date: string;
  note: string | null;
  /** Manual entries can be removed; sales come from the order tables. */
  editable: boolean;
};

export type FundSummary = {
  income_cents: number;
  expense_cents: number;
  balance_cents: number;
  by_source: { source: FundSource; income_cents: number }[];
};

/** YYYY-MM-DD of an instant in Europe/Berlin. */
export function berlinDate(iso: string): string {
  return new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Validates a hand-made entry from the app. Amount comes in cents. */
export function parseEntry(input: Record<string, unknown>, today: string):
  { ok: true; value: { kind: FundKind; amount_cents: number; category: string; title: string; occurred_on: string; note: string | null } }
  | { ok: false; message: string } {
  const kind = input.kind === "income" || input.kind === "expense" ? input.kind : null;
  if (!kind) return { ok: false, message: "Einnahme oder Ausgabe?" };
  const amount = Number(input.amount_cents);
  if (!Number.isInteger(amount) || amount <= 0 || amount > 100_000_000) return { ok: false, message: "Bitte einen Betrag eingeben." };
  const categories: readonly string[] = kind === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const category = typeof input.category === "string" ? input.category : "";
  if (!categories.includes(category)) return { ok: false, message: "Bitte eine Kategorie wählen." };
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title) return { ok: false, message: "Wofür war das? Bitte eine kurze Beschreibung." };
  if (title.length > 120) return { ok: false, message: "Die Beschreibung darf höchstens 120 Zeichen haben." };
  const occurred = typeof input.occurred_on === "string" ? input.occurred_on : "";
  if (!DATE_RE.test(occurred) || Number.isNaN(Date.parse(occurred))) return { ok: false, message: "Bitte ein Datum wählen." };
  if (occurred > today) return { ok: false, message: "Das Datum liegt in der Zukunft." };
  const note = typeof input.note === "string" && input.note.trim() ? input.note.trim() : null;
  if (note && note.length > 500) return { ok: false, message: "Die Notiz darf höchstens 500 Zeichen haben." };
  return { ok: true, value: { kind, amount_cents: amount, category, title, occurred_on: occurred, note } };
}

/** Totals for one list of entries (already filtered to the period). */
export function summarize(entries: FundEntry[]): FundSummary {
  const bySource = new Map<FundSource, number>([["tickets", 0], ["shop", 0], ["manual", 0]]);
  let income = 0;
  let expense = 0;
  for (const e of entries) {
    if (e.kind === "income") {
      income += e.amount_cents;
      bySource.set(e.source, (bySource.get(e.source) ?? 0) + e.amount_cents);
    } else {
      expense += e.amount_cents;
    }
  }
  return {
    income_cents: income,
    expense_cents: expense,
    balance_cents: income - expense,
    by_source: [...bySource].map(([source, income_cents]) => ({ source, income_cents })),
  };
}

/** Newest first; on the same day sales before hand entries, then by title for a stable order. */
export function sortEntries(entries: FundEntry[]): FundEntry[] {
  return [...entries].sort((a, b) =>
    a.date !== b.date ? (a.date < b.date ? 1 : -1)
      : a.source !== b.source ? (a.source === "manual" ? 1 : -1)
        : a.title.localeCompare(b.title, "de"));
}
