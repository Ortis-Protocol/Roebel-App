// Sponsoren: rules shared by /api/org-sponsors. Pure functions only (tested with node:test).

export const MAX_SPONSORS = 30;

export type SponsorInput = { sponsor_account_id: string | null; name: string | null; website_url: string | null; perk: string | null };

type Result<T> = { ok: true; value: T } | { ok: false; message: string };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Accepts "example.de", "http://…" or "https://…" and returns a clean https URL, or null. */
export function normalizeWebsite(raw: unknown): string | null | undefined {
  if (typeof raw !== "string" || !raw.trim()) return null;
  let t = raw.trim();
  if (/^http:\/\//i.test(t)) t = `https://${t.slice(7)}`;
  if (!/^https:\/\//i.test(t)) t = `https://${t}`;
  try {
    const u = new URL(t);
    if (!u.hostname.includes(".") || u.username || u.password) return undefined;
    const out = u.toString();
    return out.length <= 300 ? out : undefined;
  } catch {
    return undefined;
  }
}

/** Validates one sponsor from the admin form. Either a linked Ortis account or a name is needed. */
export function parseSponsor(input: Record<string, unknown>, orgId: string): Result<SponsorInput> {
  const linked = typeof input.sponsor_account_id === "string" && UUID_RE.test(input.sponsor_account_id) ? input.sponsor_account_id : null;
  if (linked && linked === orgId) return { ok: false, message: "Eine Organisation kann nicht ihr eigener Sponsor sein." };
  const name = typeof input.name === "string" ? input.name.trim().replace(/\s+/g, " ") : "";
  if (name.length > 80) return { ok: false, message: "Der Name darf höchstens 80 Zeichen haben." };
  if (!linked && !name) return { ok: false, message: "Wähle ein Unternehmen aus oder gib einen Namen ein." };
  const website = normalizeWebsite(input.website_url);
  if (website === undefined) return { ok: false, message: "Die Webadresse ist ungültig." };
  const perk = typeof input.perk === "string" ? input.perk.trim() : "";
  if (perk.length > 140) return { ok: false, message: "Der Vorteil darf höchstens 140 Zeichen haben." };
  return { ok: true, value: { sponsor_account_id: linked, name: name || null, website_url: website, perk: perk || null } };
}

/** New order from the client: must be exactly the org's current ids, each once. */
export function validOrder(ids: unknown, current: string[]): string[] | null {
  if (!Array.isArray(ids) || ids.length !== current.length) return null;
  const set = new Set(current);
  const seen = new Set<string>();
  for (const id of ids) {
    if (typeof id !== "string" || !set.has(id) || seen.has(id)) return null;
    seen.add(id);
  }
  return ids as string[];
}

/** Initials for a sponsor without a logo: "Bäckerei Müller" → "BM". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  const letters = words.slice(0, 2).map((w) => [...w.replace(/^[^\p{L}\p{N}]+/u, "")][0] ?? "");
  return letters.join("").toUpperCase() || "?";
}
