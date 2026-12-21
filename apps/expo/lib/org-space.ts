// Mitgliederbereich: client for apps/web /api/org-space. Everything is signed: the server only answers
// people on the org's team or with an active membership. Nothing here is cached on the device.
import { postSigned, ORG_SPACE_SCOPE, type OrgSpaceAction, type SigningAccount } from './signed-request';

export type SpaceItem = {
  id: string;
  kind: 'post' | 'event';
  title: string | null;
  body: string;
  starts_at: string | null;
  location: string | null;
  created_at: string;
  author: { name: string; avatar: string | null };
  mine: boolean;
  can_remove: boolean;
  going_count: number;
  i_am_going: boolean;
  going_names: string[] | null;
};
export type SpaceData = { org_name: string; role: 'team' | 'member'; posts: SpaceItem[]; events: SpaceItem[] };

const PATH = '/api/org-space';

function call<T>(account: SigningAccount, action: OrgSpaceAction, orgId: string, payload: Record<string, unknown> = {}) {
  return postSigned<T>(PATH, account, action, { org_account_id: orgId, ...payload }, ORG_SPACE_SCOPE);
}

export const fetchSpace = (account: SigningAccount, orgId: string) => call<SpaceData>(account, 'space_list', orgId);

export const postToSpace = (account: SigningAccount, orgId: string, body: string) =>
  call<{ id: string }>(account, 'space_post', orgId, { kind: 'post', body });

export const addSpaceEvent = (
  account: SigningAccount, orgId: string, e: { title: string; body: string; starts_at: string; location: string },
) => call<{ id: string }>(account, 'space_post', orgId, { kind: 'event', ...e });

export const removeSpaceItem = (account: SigningAccount, orgId: string, id: string) =>
  call<{ ok: true }>(account, 'space_remove', orgId, { id });

export const rsvpSpaceEvent = (account: SigningAccount, orgId: string, id: string, going: boolean) =>
  call<{ going_count: number; i_am_going: boolean }>(account, 'space_rsvp', orgId, { id, going });

/** "TT.MM.JJJJ" + "HH:MM" (local time) → ISO, or null. */
export function localDateTimeToIso(date: string, time: string): string | null {
  const d = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(date.trim());
  const t = /^(\d{1,2}):(\d{2})$/.exec(time.trim() || '00:00');
  if (!d || !t) return null;
  const [day, month, year, hour, minute] = [Number(d[1]), Number(d[2]), Number(d[3]), Number(t[1]), Number(t[2])];
  if (hour > 23 || minute > 59) return null;
  const at = new Date(year, month - 1, day, hour, minute);
  if (at.getFullYear() !== year || at.getMonth() !== month - 1 || at.getDate() !== day) return null;
  return at.toISOString();
}
