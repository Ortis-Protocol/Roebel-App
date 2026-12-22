// Unterstützen-Aktionen: client for apps/web /api/org-campaigns. Reading and supporting are public (no
// signature; supporters may come without an account); creating and closing are signed, owner/admin only.
import * as WebBrowser from 'expo-web-browser';
import {
  getApiBaseUrl, postSigned, ORG_CAMPAIGNS_SCOPE, type ApiResult, type OrgCampaignsAction, type SigningAccount,
} from './signed-request';

/** A picture or video of an Aktion (Supabase Storage or Cloudflare Stream HLS). */
export type CampaignMedia = { type: 'image' | 'video'; url: string };

export type Campaign = {
  id: string;
  account_id: string;
  org_name: string;
  title: string;
  description: string;
  goal_cents: number;
  ends_on: string | null;
  status: 'active' | 'closed';
  raised_cents: number;
  supporter_count: number;
  percent: number;
  open: boolean;
  days_left: number | null;
  payments_ready: boolean;
  created_at: string;
  media?: CampaignMedia[];
};
export type Supporter = { name: string; message: string | null; at: string };
export type CampaignDraft = { id?: string; title: string; description: string; goal_cents: number; ends_on: string | null; media: CampaignMedia[] };

const PATH = '/api/org-campaigns';
export const SUPPORT_PRESETS_CENTS = [1000, 2500, 5000];

async function getJson<T>(url: string): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    const json = (await res.json()) as ApiResult<T>;
    return json.ok ? json.data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export const fetchOrgCampaigns = async (orgId: string): Promise<Campaign[]> =>
  (await getJson<{ campaigns: Campaign[] }>(`${getApiBaseUrl()}${PATH}?org=${encodeURIComponent(orgId)}`))?.campaigns ?? [];

export const fetchCampaign = (id: string) =>
  getJson<{ campaign: Campaign; supporters: Supporter[] }>(`${getApiBaseUrl()}${PATH}?id=${encodeURIComponent(id)}`);

/** The public page of an Aktion, for sharing (works without the app). */
export const campaignWebUrl = (id: string) => `${getApiBaseUrl()}/aktion/${id}`;

export async function startSupport(
  campaignId: string, input: { amount_cents: number; display_name: string; show_name: boolean; message: string },
): Promise<ApiResult<{ url: string; support_id: string }>> {
  try {
    const res = await fetch(`${getApiBaseUrl()}${PATH}/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ campaign_id: campaignId, ...input, app: true }),
    });
    return (await res.json()) as ApiResult<{ url: string; support_id: string }>;
  } catch {
    return { ok: false, code: 'NETWORK', message: 'Keine Verbindung. Bitte versuche es erneut.' };
  }
}

/** Stripe Checkout in the in-app browser; the return page hands back on roebel://aktion/<id>?unterstuetzt=… */
export async function openSupportCheckout(url: string): Promise<'paid' | 'pending' | 'cancelled' | 'closed'> {
  try {
    const r = await WebBrowser.openAuthSessionAsync(url, 'roebel://aktion', { showInRecents: true });
    if (r.type !== 'success') return 'closed';
    if (r.url.includes('unterstuetzt=danke')) return 'paid';
    if (r.url.includes('unterstuetzt=offen')) return 'pending';
    return 'cancelled';
  } catch {
    return 'closed';
  }
}

function call<T>(account: SigningAccount, action: OrgCampaignsAction, orgId: string, payload: Record<string, unknown> = {}) {
  return postSigned<T>(PATH, account, action, { org_account_id: orgId, ...payload }, ORG_CAMPAIGNS_SCOPE);
}

export const listOrgCampaigns = (account: SigningAccount, orgId: string) =>
  call<{ campaigns: Campaign[]; enabled: boolean; payments_ready: boolean }>(account, 'admin_list', orgId);

export const saveCampaign = (account: SigningAccount, orgId: string, draft: CampaignDraft) =>
  call<{ campaign_id: string }>(account, 'admin_save', orgId, draft);

export const closeCampaign = (account: SigningAccount, orgId: string, id: string) =>
  call<{ ok: true }>(account, 'admin_close', orgId, { id });

export function euroShort(cents: number): string {
  return `${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })} €`;
}
