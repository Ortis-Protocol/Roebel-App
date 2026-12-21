// Sponsoren: client for apps/web /api/org-sponsors. The lists are public (no signature); changes are
// signed and owner/admin only. Searching for a business to link reads the public accounts table.
import { supabase } from './supabase';
import {
  getApiBaseUrl, postSigned, ORG_SPONSORS_SCOPE, type ApiResult, type OrgSponsorsAction, type SigningAccount,
} from './signed-request';

export type Sponsor = {
  id: string;
  name: string;
  logo_url: string | null;
  sponsor_account_id: string | null;
  website_url: string | null;
  perk: string | null;
};
export type SupportedOrg = { id: string; name: string; logo_url: string | null };
export type SponsorDraft = { id?: string; sponsor_account_id: string | null; name: string; website_url: string; perk: string };
export type AccountHit = { id: string; name: string; avatar_url: string | null; sub_type: string | null };

const PATH = '/api/org-sponsors';

async function getJson<T>(url: string): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const json = (await (await fetch(url, { signal: controller.signal })).json()) as ApiResult<T>;
    return json.ok ? json.data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export const fetchSponsors = async (orgId: string): Promise<Sponsor[]> =>
  (await getJson<{ sponsors: Sponsor[] }>(`${getApiBaseUrl()}${PATH}?org=${encodeURIComponent(orgId)}`))?.sponsors ?? [];

export const fetchSupportedOrgs = async (accountId: string): Promise<SupportedOrg[]> =>
  (await getJson<{ orgs: SupportedOrg[] }>(`${getApiBaseUrl()}${PATH}?sponsor=${encodeURIComponent(accountId)}`))?.orgs ?? [];

/** Organisation accounts by name, for linking a sponsor (businesses first). */
export async function searchOrgAccounts(query: string, excludeId?: string): Promise<AccountHit[]> {
  const q = query.trim().replace(/[%_,()]/g, ' ');
  if (q.length < 2) return [];
  const { data } = await supabase.from('accounts').select('id, name, avatar_url, sub_type')
    .eq('account_type', 'organisation').ilike('name', `%${q}%`).limit(10);
  return ((data ?? []) as AccountHit[])
    .filter((a) => a.id !== excludeId)
    .sort((a, b) => Number(b.sub_type === 'unternehmen') - Number(a.sub_type === 'unternehmen'));
}

function call<T>(account: SigningAccount, action: OrgSponsorsAction, orgId: string, payload: Record<string, unknown> = {}) {
  return postSigned<T>(PATH, account, action, { org_account_id: orgId, ...payload }, ORG_SPONSORS_SCOPE);
}

export const listOrgSponsors = (account: SigningAccount, orgId: string) =>
  call<{ sponsors: Sponsor[]; enabled: boolean }>(account, 'admin_list', orgId);

export const saveSponsor = (account: SigningAccount, orgId: string, d: SponsorDraft) =>
  call<{ id: string }>(account, 'admin_save', orgId, d);

export const removeSponsor = (account: SigningAccount, orgId: string, id: string) =>
  call<{ ok: true }>(account, 'admin_remove', orgId, { id });

export const reorderSponsors = (account: SigningAccount, orgId: string, ids: string[]) =>
  call<{ ok: true }>(account, 'admin_reorder', orgId, { ids });

/** Initials for a sponsor without a logo: "Bäckerei Müller" → "BM". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  const letters = words.slice(0, 2).map((w) => [...w.replace(/^[^\p{L}\p{N}]+/u, '')][0] ?? '');
  return letters.join('').toUpperCase() || '?';
}
