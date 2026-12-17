/**
 * Pure editing rules for the keypad amount input (German format: comma as
 * decimal separator, dot as thousands separator).
 *
 * The raw value is a plain string of digits with at most one "," — e.g.
 * "1234,5". Formatting for display happens in `formatAmountDisplay`.
 */

export type AmountKey =
  | "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9"
  | "," | "back";

export type AmountEdit =
  | { kind: "ok"; value: string }
  /** The key was refused (too many decimals / digits) — shake lightly. */
  | { kind: "rejected"; value: string }
  /** The new value is above `max` — refused, warn. */
  | { kind: "over-max"; value: string };

const MAX_INT_DIGITS = 9;

export function parseAmount(raw: string): number {
  if (!raw) return 0;
  const n = Number(raw.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

export function applyAmountKey(
  raw: string,
  key: AmountKey,
  opts: { decimals?: number; max?: number } = {}
): AmountEdit {
  const decimals = opts.decimals ?? 2;

  if (key === "back") return { kind: "ok", value: raw.slice(0, -1) };

  const [int = "", frac] = raw.split(",");

  if (key === ",") {
    if (decimals === 0 || raw.includes(",")) return { kind: "rejected", value: raw };
    return { kind: "ok", value: (raw === "" ? "0" : raw) + "," };
  }

  let next: string;
  if (frac !== undefined) {
    if (frac.length >= decimals) return { kind: "rejected", value: raw };
    next = raw + key;
  } else {
    if (int === "0") next = key; // no leading zeros
    else if (int.length >= MAX_INT_DIGITS) return { kind: "rejected", value: raw };
    else next = raw + key;
  }

  if (opts.max !== undefined && parseAmount(next) > opts.max) {
    return { kind: "over-max", value: raw };
  }
  return { kind: "ok", value: next };
}

/** "1234,5" → "1.234,5"; "" → "0". Keeps a trailing comma while typing. */
export function formatAmountDisplay(raw: string): string {
  if (!raw) return "0";
  const [int, frac] = raw.split(",");
  const grouped = (int || "0").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return frac === undefined ? grouped : `${grouped},${frac}`;
}
