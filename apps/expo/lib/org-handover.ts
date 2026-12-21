// Inhaberschaft übergeben: client for apps/web /api/org-handover. Everything is signed: the owner
// asks a successor, the successor accepts or declines. Wallets travel only to pick a person; the
// screens show names and pictures.
import { postSigned, ORG_HANDOVER_SCOPE, type OrgHandoverAction, type SigningAccount } from './signed-request';

export type FromAfter = 'admin' | 'member' | 'leave';
export type HandoverStatus = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired';
export type HandoverPerson = { wallet_address: string; username: string | null; avatar_url: string | null };
export type Candidate = HandoverPerson & { role: 'owner' | 'admin' | 'member' | 'club' };
export type OpenHandover = {
  id: string; status: HandoverStatus; from_after: FromAfter; message: string | null;
  created_at: string; expires_at: string; to: HandoverPerson;
};
export type HandoverView = {
  handover: { id: string; status: HandoverStatus; from_after: FromAfter; message: string | null; created_at: string; expires_at: string };
  org: { id: string; name: string; avatar_url: string | null } | null;
  from: HandoverPerson;
  to: HandoverPerson;
  role: 'successor' | 'owner';
};

const PATH = '/api/org-handover';
const call = <T,>(account: SigningAccount, action: OrgHandoverAction, payload: Record<string, unknown>) =>
  postSigned<T>(PATH, account, action, payload, ORG_HANDOVER_SCOPE);

export const handoverStatus = (account: SigningAccount, orgId: string) =>
  call<{ enabled: boolean; candidates: Candidate[]; handover: OpenHandover | null }>(account, 'handover_status', { org_account_id: orgId });

export const startHandover = (account: SigningAccount, orgId: string, toWallet: string, fromAfter: FromAfter, message: string) =>
  call<{ id: string }>(account, 'handover_start', { org_account_id: orgId, to_wallet: toWallet, from_after: fromAfter, message });

export const cancelHandover = (account: SigningAccount, orgId: string) =>
  call<{ ok: true }>(account, 'handover_cancel', { org_account_id: orgId });

export const viewHandover = (account: SigningAccount, id: string) => call<HandoverView>(account, 'handover_view', { id });
export const acceptHandover = (account: SigningAccount, id: string) =>
  call<{ ok: true; org_account_id: string }>(account, 'handover_accept', { id });
export const declineHandover = (account: SigningAccount, id: string) => call<{ ok: true }>(account, 'handover_decline', { id });

export const ROLE_LABEL: Record<Candidate['role'], string> = {
  owner: 'Inhaber', admin: 'Admin', member: 'Team', club: 'Mitglied',
};

export const FROM_AFTER_LABEL: Record<FromAfter, { title: string; text: string }> = {
  admin: { title: 'Als Admin bleiben', text: 'Du hilfst weiter mit und kannst fast alles verwalten.' },
  member: { title: 'Im Team bleiben', text: 'Du bleibst dabei, verwaltest aber nichts mehr.' },
  leave: { title: 'Ganz austreten', text: 'Du verlässt das Team der Organisation.' },
};

/** "noch 12 Tage" until the request expires. */
export function daysLeft(expiresAt: string, now = new Date()): string {
  const days = Math.ceil((new Date(expiresAt).getTime() - now.getTime()) / 86_400_000);
  if (days <= 0) return 'läuft heute ab';
  return days === 1 ? 'noch 1 Tag' : `noch ${days} Tage`;
}
