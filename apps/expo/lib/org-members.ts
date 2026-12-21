// "Mitglied werden": client for apps/web /api/org-members. Club membership, separate from the org team
// (account_owners). Reads of the public info need no signature; everything else is signed.
import { getApiBaseUrl, postSigned, ORG_MEMBERS_SCOPE, type ApiResult, type SigningAccount, type OrgMembersAction } from './signed-request';

export type MembershipStatus = 'pending' | 'active' | 'declined' | 'left' | 'removed';
export type MembershipInfo = { enabled: boolean; require_approval: boolean; questions: string[]; member_count: number };
export type MembershipSettings = { enabled: boolean; require_approval: boolean; questions: string[]; welcome_message: string | null };
export type MembershipPerson = {
  wallet: string;
  status: 'pending' | 'active';
  answers: { q: string; a: string }[];
  created_at: string;
  decided_at: string | null;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
};
export type MembershipAdminList = { settings: MembershipSettings; requests: MembershipPerson[]; members: MembershipPerson[] };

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
  call<{ status: MembershipStatus | null; welcome_message: string | null }>(account, 'member_status', orgId);

export const joinOrg = (account: SigningAccount, orgId: string, answers: string[]) =>
  call<{ status: 'pending' | 'active'; welcome_message: string | null }>(account, 'member_join', orgId, { answers });

export const leaveMembership = (account: SigningAccount, orgId: string) =>
  call<{ status: null }>(account, 'member_leave', orgId);

export const listMemberships = (account: SigningAccount, orgId: string) =>
  call<MembershipAdminList>(account, 'admin_list', orgId);

export const decideMembership = (account: SigningAccount, orgId: string, wallet: string, decision: 'approve' | 'decline' | 'remove') =>
  call<{ status: MembershipStatus }>(account, 'admin_decide', orgId, { wallet, decision });

export const saveMembershipSettings = (account: SigningAccount, orgId: string, settings: MembershipSettings) =>
  call<{ settings: MembershipSettings }>(account, 'admin_settings_save', orgId, settings);

/** Name shown for a person in the admin lists. */
export function personName(p: Pick<MembershipPerson, 'display_name' | 'username'>): string {
  return p.display_name?.trim() || (p.username ? `@${p.username}` : 'Unbekannt');
}
