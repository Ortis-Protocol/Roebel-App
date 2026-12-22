// Website ownership proof (server only): a 6-digit code goes to the e-mail address printed
// in the site's Impressum; typing it back proves control over that mailbox, which only the
// site owner can put there. Codes are stored as HMACs, live 30 minutes, 5 tries.
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

export const CODE_TTL_MINUTES = 30;
export const MAX_ATTEMPTS = 5;

/** Hosting platforms where every customer shares the registrable domain: the full host is the owner key. */
const SHARED_PLATFORMS = new Set([
  "myshopify.com", "wixsite.com", "jimdofree.com", "jimdosite.com", "jimdo.com", "wordpress.com", "github.io",
  "squarespace.com", "webflow.io", "netlify.app", "vercel.app", "blogspot.com", "carrd.co", "ionos.de", "strikingly.com",
]);

/** Free-mail and platform domains are never a business's own website. */
const NOT_A_BUSINESS_SITE = /^(gmail|googlemail|web|gmx|t-online|outlook|hotmail|icloud|yahoo|freenet|posteo|mail|instagram|facebook|google|calendly|etsy|ebay|amazon|linktr)\.[a-z]+$/;

/** What ownership is recorded for: the registrable domain, or the full host on shared platforms. */
export function ownerKey(host: string): string {
  const h = host.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  const base = h.split(".").slice(-2).join(".");
  return SHARED_PLATFORMS.has(base) ? h : base;
}

export function isBusinessSite(host: string): boolean {
  const key = ownerKey(host);
  return !NOT_A_BUSINESS_SITE.test(key) && key.includes(".") && !SHARED_PLATFORMS.has(key);
}

export function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

function secret(): string {
  const s = process.env.OWNERSHIP_CODE_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!s) throw new Error("[shop/verify] no secret configured");
  return s;
}

export function codeHash(id: string, code: string, key = secret()): string {
  return createHmac("sha256", key).update(`${id}:${code}`).digest("hex");
}

export function codeMatches(id: string, code: string, stored: string | null, key?: string): boolean {
  if (!stored || !/^\d{6}$/.test(code)) return false;
  const a = Buffer.from(codeHash(id, code, key), "hex");
  const b = Buffer.from(stored, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** i•••@laden.de: enough to recognise the address, not enough to harvest it from a chat log. */
export function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  return `${user.slice(0, 1)}•••@${domain}`;
}

/** Owner keys this organisation has verified. */
export async function verifiedDomains(db: SupabaseClient, orgId: string): Promise<string[]> {
  const res = await db.from("org_domain_verifications").select("domain")
    .eq("account_id", orgId).not("verified_at", "is", null);
  if (res.error) throw new Error(`[shop/verify] verified: ${res.error.message}`);
  return [...new Set((res.data ?? []).map((r) => (r as { domain: string }).domain))];
}
