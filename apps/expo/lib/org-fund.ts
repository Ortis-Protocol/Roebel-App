// Kasse (group fund): client for apps/web /api/org-fund, plus money formatting and the CSV export.
import { postSigned, ORG_FUND_SCOPE, type SigningAccount } from './signed-request';

export type FundSource = 'tickets' | 'shop' | 'dues' | 'campaigns' | 'manual';
export type FundKind = 'income' | 'expense';
export type FundEntry = {
  id: string;
  source: FundSource;
  kind: FundKind;
  amount_cents: number;
  gross_cents: number | null;
  fee_cents: number | null;
  category: string;
  title: string;
  date: string;
  note: string | null;
  editable: boolean;
};
export type FundOverview = {
  year: number;
  years: number[];
  summary: {
    income_cents: number;
    expense_cents: number;
    balance_cents: number;
    by_source: { source: FundSource; income_cents: number }[];
  };
  entries: FundEntry[];
  categories: { income: string[]; expense: string[] };
};
export type NewFundEntry = { kind: FundKind; amount_cents: number; category: string; title: string; occurred_on: string; note: string | null };

const PATH = '/api/org-fund';

export const fetchFund = (account: SigningAccount, orgId: string, year?: number) =>
  postSigned<FundOverview>(PATH, account, 'fund_overview', { org_account_id: orgId, ...(year ? { year } : {}) }, ORG_FUND_SCOPE);

export const addFundEntry = (account: SigningAccount, orgId: string, entry: NewFundEntry) =>
  postSigned<{ entry_id: string }>(PATH, account, 'fund_add', { org_account_id: orgId, ...entry }, ORG_FUND_SCOPE);

export const removeFundEntry = (account: SigningAccount, orgId: string, entryId: string) =>
  postSigned<{ removed: true }>(PATH, account, 'fund_remove', { org_account_id: orgId, entry_id: entryId }, ORG_FUND_SCOPE);

export const SOURCE_LABEL: Record<FundSource, string> = { tickets: 'Tickets', shop: 'Shop', dues: 'Beiträge', campaigns: 'Aktionen', manual: 'Selbst erfasst' };

/** 1234567 → "12.345,67 €" (always two decimals; a ledger shows cents). */
export function formatEuro(cents: number): string {
  const sign = cents < 0 ? '−' : '';
  const abs = Math.abs(cents);
  const euros = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}${euros},${String(abs % 100).padStart(2, '0')} €`;
}

/** "12,50" / "12.5" / "1.234,50" → cents; null when it is not a positive amount. */
export function parseEuroInput(text: string): number | null {
  const t = text.trim().replace(/\s|€/g, '');
  if (!t) return null;
  // A comma is the decimal mark; dots before it are thousands separators. Without a comma, a dot
  // followed by one or two digits at the end is a decimal mark ("12.5"), otherwise thousands.
  let normalized: string;
  if (t.includes(',')) normalized = t.replace(/\./g, '').replace(',', '.');
  else if (/\.\d{1,2}$/.test(t)) normalized = t;
  else normalized = t.replace(/\./g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const cents = Math.round(Number(normalized) * 100);
  return cents > 0 && cents <= 100_000_000 ? cents : null;
}

const csvCell = (v: string) => (/[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const csvAmount = (cents: number | null) => (cents == null ? '' : (cents / 100).toFixed(2).replace('.', ','));

/**
 * Semicolon CSV with a BOM, as German Excel and LibreOffice open it directly. Expenses are
 * negative so the column sums to the balance.
 */
export function fundCsv(entries: FundEntry[]): string {
  const head = ['Datum', 'Art', 'Quelle', 'Kategorie', 'Beschreibung', 'Betrag (EUR)', 'Brutto (EUR)', 'Gebühr (EUR)', 'Notiz'];
  const rows = entries.map((e) => [
    e.date.split('-').reverse().join('.'),
    e.kind === 'income' ? 'Einnahme' : 'Ausgabe',
    SOURCE_LABEL[e.source],
    e.category,
    e.title,
    csvAmount(e.kind === 'income' ? e.amount_cents : -e.amount_cents),
    csvAmount(e.gross_cents),
    csvAmount(e.fee_cents),
    e.note ?? '',
  ]);
  return '\uFEFF' + [head, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}
