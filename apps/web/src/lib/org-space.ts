// Mitgliederbereich: rules shared by /api/org-space. Pure functions only (tested with node:test).

export type SpaceRole = "team" | "member";
export type SpaceItemInput =
  | { kind: "post"; title: null; body: string; starts_at: null; location: null }
  | { kind: "event"; title: string; body: string; starts_at: string; location: string | null };

type Result<T> = { ok: true; value: T } | { ok: false; message: string };

export const MAX_BODY = 4000;

/**
 * Validates a new item. Members may write on the Pinnwand; only the team creates Termine (dates
 * carry the org's name, so the people who run it decide them). A date may not lie in the past.
 */
export function parseSpaceItem(input: Record<string, unknown>, role: SpaceRole, now: Date = new Date()): Result<SpaceItemInput> {
  const kind = input.kind === "event" ? "event" : input.kind === "post" ? "post" : null;
  if (!kind) return { ok: false, message: "Unbekannte Art." };
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (body.length > MAX_BODY) return { ok: false, message: `Höchstens ${MAX_BODY} Zeichen.` };
  if (kind === "post") {
    if (!body) return { ok: false, message: "Schreib etwas." };
    return { ok: true, value: { kind, title: null, body, starts_at: null, location: null } };
  }
  if (role !== "team") return { ok: false, message: "Termine legen Inhaber und Admins an." };
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title || title.length > 120) return { ok: false, message: "Der Termin braucht einen Titel (bis 120 Zeichen)." };
  const starts = typeof input.starts_at === "string" ? new Date(input.starts_at) : null;
  if (!starts || Number.isNaN(starts.getTime())) return { ok: false, message: "Datum oder Uhrzeit fehlt." };
  if (starts.getTime() < now.getTime() - 60 * 60 * 1000) return { ok: false, message: "Der Termin liegt in der Vergangenheit." };
  const location = typeof input.location === "string" ? input.location.trim().slice(0, 200) : "";
  return { ok: true, value: { kind, title, body, starts_at: starts.toISOString(), location: location || null } };
}

/** Who may remove an item: its author, or anyone on the team. */
export function canRemove(item: { author_wallet: string }, wallet: string, role: SpaceRole): boolean {
  return role === "team" || item.author_wallet === wallet.toLowerCase();
}

/** Termine that are still to come or started less than 6 hours ago, soonest first. */
export function upcoming<T extends { starts_at: string | null }>(items: T[], now: Date = new Date()): T[] {
  const from = now.getTime() - 6 * 60 * 60 * 1000;
  return items
    .filter((i) => i.starts_at && new Date(i.starts_at).getTime() >= from)
    .sort((a, b) => new Date(a.starts_at as string).getTime() - new Date(b.starts_at as string).getTime());
}
