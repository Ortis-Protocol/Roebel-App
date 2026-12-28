const BERLIN = "Europe/Berlin";

/** Today's date in the town's timezone, as YYYY-MM-DD. */
export function todayBerlin(): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: BERLIN }).format(new Date());
}

const noon = (date: string) => new Date(`${date}T12:00:00Z`);

export function longDate(date: string): string {
  return new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(noon(date));
}

export function dayHeading(date: string): string {
  const today = todayBerlin();
  if (date === today) return "Heute";
  const tomorrow = new Date(noon(today).getTime() + 86400000).toISOString().slice(0, 10);
  if (date === tomorrow) return "Morgen";
  return longDate(date);
}

export function shortTime(time: string | null): string | null {
  return time ? time.slice(0, 5) + " Uhr" : null;
}

export function ago(iso: string): string {
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 3600) return `vor ${Math.max(1, Math.round(seconds / 60))} Min.`;
  if (seconds < 86400) return `vor ${Math.round(seconds / 3600)} Std.`;
  if (seconds < 7 * 86400) return `vor ${Math.round(seconds / 86400)} Tg.`;
  return new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", year: "numeric", timeZone: BERLIN }).format(new Date(iso));
}

export function dateFromUnix(unix: number): string {
  return new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "long", year: "numeric", timeZone: BERLIN }).format(new Date(unix * 1000));
}

/** "13.5", "13,00" and "13" become "13,50 €"; anything else is shown as written. */
export function price(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const n = Number(raw.replace(",", "."));
  if (!Number.isFinite(n)) return raw;
  return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(n);
}

export const shortKey = (hex: string) => `${hex.slice(0, 8)}…${hex.slice(-4)}`;
