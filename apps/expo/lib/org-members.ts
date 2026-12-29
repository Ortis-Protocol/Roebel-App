// "Mitglied werden": client for apps/web /api/org-members. Club membership, separate from the org team
// (account_owners). Reads of the public info need no signature; everything else is signed.
import * as WebBrowser from 'expo-web-browser';
import { getApiBaseUrl, postSigned, ORG_MEMBERS_SCOPE, type ApiResult, type SigningAccount, type OrgMembersAction } from './signed-request';

export type MembershipStatus = 'pending' | 'active' | 'declined' | 'left' | 'removed';
export type DuesInterval = 'month' | 'year';
export type DuesOffer = { amount_cents: number | null; interval: DuesInterval };
export type MemberDues = {
  standing: 'paid' | 'past_due' | 'open';
  paid_until: string | null;
  cancel_at_period_end: boolean;
  amount_cents: number | null;
  interval: DuesInterval | null;
};
/** Mitgliedsausweis: not asked · waiting for the organisation · waiting for the member · accepted and valid. */
export type MemberCredentialState = 'none' | 'requested' | 'offered' | 'held';
export type MemberCredential = { state: MemberCredentialState };
export type MembershipInfo = { enabled: boolean; require_approval: boolean; questions: string[]; member_count: number; dues: DuesOffer | null };
export type MembershipSettings = {
  enabled: boolean; require_approval: boolean; questions: string[]; welcome_message: string | null;
  dues_enabled: boolean; dues_amount_cents: number | null; dues_interval: DuesInterval;
};
export type MembershipPerson = {
  wallet: string;
  status: 'pending' | 'active';
  answers: { q: string; a: string }[];
  created_at: string;
  decided_at: string | null;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  dues: MemberDues | null;
  credential?: MemberCredentialState | null;
};
export type MembershipAdminList = {
  settings: MembershipSettings; dues_available: boolean; payments_ready: boolean;
  requests: MembershipPerson[]; members: MembershipPerson[];
  /** Ausweis types the organisation can hand to members; empty when it has none. */
  credential_types?: { typeId: string; name: string }[];
};
/** member_status: the org's dues offer merged with this member's own dues (null when the org takes none). */
export type OwnDues = DuesOffer & Partial<MemberDues>;

const PATH = '/api/org-members';

export async function fetchMembershipInfo(orgId: string): Promise<MembershipInfo | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(`${getApiBaseUrl()}${PATH}?org=${encodeURIComponent(orgId)}`, { signal: controller.signal });
    const json = (await res.json()) as ApiResult<MembershipInfo>;
    return json.ok ? json.data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function call<T>(account: SigningAccount, action: OrgMembersAction, orgId: string, payload: Record<string, unknown> = {}) {
  return postSigned<T>(PATH, account, action, { org_account_id: orgId, ...payload }, ORG_MEMBERS_SCOPE);
}

export const membershipStatus = (account: SigningAccount, orgId: string) =>
  call<{ status: MembershipStatus | null; welcome_message: string | null; dues: OwnDues | null; credential?: MemberCredential | null }>(account, 'member_status', orgId);

/** Asks the organisation for a Mitgliedsausweis, or takes the wish back. The member still accepts the Ausweis later. */
export const requestMemberCredential = (account: SigningAccount, orgId: string, want: boolean) =>
  call<{ credential: MemberCredential | null }>(account, 'member_credential', orgId, { want });

export const joinOrg = (account: SigningAccount, orgId: string, answers: string[]) =>
  call<{ status: 'pending' | 'active'; welcome_message: string | null }>(account, 'member_join', orgId, { answers });

export const leaveMembership = (account: SigningAccount, orgId: string) =>
  call<{ status: null }>(account, 'member_leave', orgId);

export const startDues = (account: SigningAccount, orgId: string) =>
  call<{ url: string; id: string }>(account, 'member_dues_start', orgId);

export const cancelDues = (account: SigningAccount, orgId: string) =>
  call<{ dues: MemberDues }>(account, 'member_dues_cancel', orgId);

/** Stripe Checkout in the in-app browser; the return page hands back on roebel://mitglied/<org>?beitrag=… */
export async function openDuesCheckout(url: string): Promise<'paid' | 'pending' | 'cancelled' | 'closed'> {
  try {
    const r = await WebBrowser.openAuthSessionAsync(url, 'roebel://mitglied', { showInRecents: true });
    if (r.type !== 'success') return 'closed';
    if (r.url.includes('beitrag=danke')) return 'paid';
    if (r.url.includes('beitrag=offen')) return 'pending';
    return 'cancelled';
  } catch {
    return 'closed';
  }
}

export function formatDuesAmount(cents: number | null, interval: DuesInterval | null): string {
  if (!cents) return '';
  const euro = (cents / 100).toLocaleString('de-DE', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 });
  return `${euro} € ${interval === 'month' ? 'im Monat' : 'im Jahr'}`;
}

export const listMemberships = (account: SigningAccount, orgId: string) =>
  call<MembershipAdminList>(account, 'admin_list', orgId);

export const decideMembership = (account: SigningAccount, orgId: string, wallet: string, decision: 'approve' | 'decline' | 'remove') =>
  call<{ status: MembershipStatus; credential_held?: boolean }>(account, 'admin_decide', orgId, { wallet, decision });

export const saveMembershipSettings = (account: SigningAccount, orgId: string, settings: MembershipSettings) =>
  call<{ settings: MembershipSettings }>(account, 'admin_settings_save', orgId, settings);

/** Name shown for a person in the admin lists. */
export function personName(p: Pick<MembershipPerson, 'display_name' | 'username'>): string {
  return p.display_name?.trim() || (p.username ? `@${p.username}` : 'Unbekannt');
}
