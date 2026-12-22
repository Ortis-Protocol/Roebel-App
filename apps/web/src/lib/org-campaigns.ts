// Unterstützen-Aktionen: rules shared by /api/org-campaigns and the return pages. Pure functions only
// (tested with node:test). The Stripe and database side lives in lib/org-campaigns-server.ts.

export const MIN_GOAL_CENTS = 1000;
export const MAX_GOAL_CENTS = 10000000;
export const MIN_SUPPORT_CENTS = 100;
export const MAX_SUPPORT_CENTS = 100000;
export const SUPPORT_PRESETS_CENTS = [1000, 2500, 5000] as const;

export const MAX_CAMPAIGN_IMAGES = 8;
export const MAX_CAMPAIGN_VIDEOS = 1;

/** A picture or video of an Aktion: our Supabase Storage (images, short videos) or Cloudflare Stream (HLS). */
export type CampaignMedia = { type: "image" | "video"; url: string };
export type CampaignInput = {
  title: string; description: string; goal_cents: number; ends_on: string | null; media: CampaignMedia[];
};
export type SupportInput = { amount_cents: number; display_name: string | null; show_name: boolean; message: string | null };

type Result<T> = { ok: true; value: T } | { ok: false; message: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Validates the admin's form. `today` is the Berlin date (YYYY-MM-DD); an end date must not lie before it. */
export function parseCampaign(input: Record<string, unknown>, today: string): Result<CampaignInput> {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (title.length < 3 || title.length > 80) return { ok: false, message: "Der Titel braucht 3 bis 80 Zeichen." };
  const description = typeof input.description === "string" ? input.description.trim() : "";
  if (description.length > 2000) return { ok: false, message: "Die Beschreibung darf höchstens 2.000 Zeichen haben." };
  const goal = Number(input.goal_cents);
  if (!Number.isInteger(goal) || goal < MIN_GOAL_CENTS || goal > MAX_GOAL_CENTS) {
    return { ok: false, message: "Das Ziel muss zwischen 10 € und 100.000 € liegen." };
  }
  const rawEnd = typeof input.ends_on === "string" ? input.ends_on.trim() : "";
  let ends_on: string | null = null;
  if (rawEnd) {
    if (!DATE_RE.test(rawEnd) || Number.isNaN(new Date(`${rawEnd}T00:00:00Z`).getTime())) return { ok: false, message: "Das Enddatum ist ungültig." };
    if (rawEnd < today) return { ok: false, message: "Das Enddatum liegt in der Vergangenheit." };
    ends_on = rawEnd;
  }
  const media = parseMedia(input.media);
  if (!media.ok) return media;
  return { ok: true, value: { title, description, goal_cents: goal, ends_on, media: media.value } };
}

/** Only files we host: public Supabase Storage objects, or Cloudflare Stream for videos. */
export function isAllowedMediaUrl(type: CampaignMedia["type"], raw: string): boolean {
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== "https:" || raw.length > 500) return false;
  if (u.hostname.endsWith(".supabase.co") && u.pathname.startsWith("/storage/v1/object/public/")) return true;
  return type === "video" && u.hostname.endsWith(".cloudflarestream.com");
}

/** Up to 8 pictures and 1 video, in the order the organisation chose. Missing = none. */
export function parseMedia(raw: unknown): Result<CampaignMedia[]> {
  if (raw === undefined || raw === null) return { ok: true, value: [] };
  if (!Array.isArray(raw)) return { ok: false, message: "Bilder und Video sind ungültig." };
  const out: CampaignMedia[] = [];
  for (const item of raw) {
    const type = (item as { type?: unknown })?.type;
    const url = (item as { url?: unknown })?.url;
    if ((type !== "image" && type !== "video") || typeof url !== "string" || !isAllowedMediaUrl(type, url)) {
      return { ok: false, message: "Eine Datei konnte nicht übernommen werden. Bitte lade sie erneut hoch." };
    }
    out.push({ type, url });
  }
  if (out.filter((m) => m.type === "image").length > MAX_CAMPAIGN_IMAGES) return { ok: false, message: `Höchstens ${MAX_CAMPAIGN_IMAGES} Bilder.` };
  if (out.filter((m) => m.type === "video").length > MAX_CAMPAIGN_VIDEOS) return { ok: false, message: "Höchstens ein Video." };
  return { ok: true, value: out };
}

/** Cloudflare Stream HLS → its embeddable player page (for the website); other URLs stay as they are. */
export function videoEmbedUrl(url: string): string | null {
  const m = /^https:\/\/([a-z0-9-]+\.cloudflarestream\.com)\/([a-z0-9]+)\//i.exec(url);
  return m ? `https://${m[1]}/${m[2]}/iframe` : null;
}

/** Validates a supporter's choice. Name and message are optional; a hidden name is still kept for the org. */
export function parseSupport(input: Record<string, unknown>): Result<SupportInput> {
  const amount = Number(input.amount_cents);
  if (!Number.isInteger(amount) || amount < MIN_SUPPORT_CENTS || amount > MAX_SUPPORT_CENTS) {
    return { ok: false, message: "Bitte einen Betrag zwischen 1 € und 1.000 € wählen." };
  }
  const name = typeof input.display_name === "string" ? input.display_name.trim().replace(/\s+/g, " ") : "";
  if (name.length > 40) return { ok: false, message: "Der Name darf höchstens 40 Zeichen haben." };
  const message = typeof input.message === "string" ? input.message.trim() : "";
  if (message.length > 200) return { ok: false, message: "Die Nachricht darf höchstens 200 Zeichen haben." };
  return {
    ok: true,
    value: { amount_cents: amount, display_name: name || null, show_name: input.show_name !== false, message: message || null },
  };
}

/** Whether an Aktion still takes support: active and not past its end date (the end date itself counts). */
export function isCampaignOpen(c: { status: string; ends_on: string | null }, today: string): boolean {
  return c.status === "active" && (!c.ends_on || c.ends_on >= today);
}

/** Progress for the bar, 0–100. Over-funded stays at 100; the total shows the rest. */
export function progressPercent(raisedCents: number, goalCents: number): number {
  if (goalCents <= 0) return 0;
  return Math.max(0, Math.min(100, Math.floor((raisedCents / goalCents) * 100)));
}

/** Public name of a supporter: the name only when they chose to show it. */
export function publicSupporterName(s: { display_name: string | null; show_name: boolean }): string {
  return s.show_name && s.display_name ? s.display_name : "Anonym";
}

/** Days left until the end date, counted in Berlin dates; null without an end date. */
export function daysLeft(endsOn: string | null, today: string): number | null {
  if (!endsOn) return null;
  const ms = new Date(`${endsOn}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime();
  return Math.max(0, Math.round(ms / 86_400_000));
}
