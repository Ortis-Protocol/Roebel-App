// What a signed-in person may read and change of their own private data: contact data, direct messages,
// notifications. `wallet` always comes from the verified session, never from the request body.
export interface PrivateStore {
  profile(wallet: string): Promise<{ email: string | null; phone_number: string | null }>;
  setEmail(wallet: string, email: string): Promise<void>;
  /** Lowercase ids of the accounts this wallet runs (personal, or owner/admin of an organisation). */
  managedAccounts(wallet: string): Promise<string[]>;
  conversation(id: string): Promise<ConversationRow | null>;
  inbox(accountId: string): Promise<unknown[]>;
  unread(accountId: string): Promise<number>;
  accountExists(id: string): Promise<boolean>;
  openConversation(first: string, second: string): Promise<ConversationRow>;
  messages(conversationId: string, limit: number, before?: string): Promise<unknown[]>;
  send(row: NewMessage): Promise<unknown>;
  markRead(conversationId: string, accountId: string): Promise<void>;
  notifications(wallet: string, offset: number, limit: number): Promise<unknown[]>;
  notificationsUnread(wallet: string): Promise<number>;
  markNotificationRead(wallet: string, id: string): Promise<void>;
  markNotificationsRead(wallet: string): Promise<void>;
  deleteNotification(wallet: string, id: string): Promise<void>;
  miniAppUnread(wallet: string): Promise<string[]>;
  markMiniAppRead(wallet: string, slug: string): Promise<void>;
  /** Tells the author about the caller's latest recorded tip; false when there is none. */
  thankForTip(wallet: string, tip: { to: string; contextType: string; contextId: string }): Promise<boolean>;
  /** Secret name of this wallet's live channel; null when live updates are not set up. */
  channel(wallet: string): Promise<string | null>;
}

export interface ConversationRow {
  id: string;
  participant_one_account_id: string | null;
  participant_two_account_id: string | null;
}

export interface NewMessage {
  conversation_id: string;
  sender_account_id: string;
  content: string;
  sticker_reward_id: string | null;
  payment: { txHash: string; networkId: string; amount: number } | null;
}

export class PrivateError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export const NOTIFICATIONS_PAGE = 20;
const MESSAGE_MAX = 10_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const WALLET_RE = /^0x[0-9a-f]{40}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const bad = (message = "Ungültige Anfrage.") => new PrivateError(400, "BAD_REQUEST", message);
// One answer for "does not exist" and "not yours", so ids cannot be probed.
const notFound = () => new PrivateError(404, "NOT_FOUND", "Das wurde nicht gefunden.");

function uuid(v: unknown): string {
  const s = typeof v === "string" ? v.toLowerCase() : "";
  if (!UUID_RE.test(s)) throw bad();
  return s;
}

function text(v: unknown, max: number): string {
  if (typeof v !== "string" || !v.trim() || v.length > max) throw bad();
  return v.trim();
}

function payment(v: unknown): NewMessage["payment"] {
  if (v === undefined || v === null) return null;
  const p = v as Record<string, unknown>;
  if (typeof p.txHash !== "string" || p.txHash.length > 100 || typeof p.networkId !== "string" || p.networkId.length > 40) throw bad();
  if (typeof p.amount !== "number" || !Number.isFinite(p.amount) || p.amount <= 0) throw bad();
  return { txHash: p.txHash, networkId: p.networkId, amount: p.amount };
}

async function ownAccount(store: PrivateStore, wallet: string, v: unknown): Promise<string> {
  const id = uuid(v);
  if (!(await store.managedAccounts(wallet)).includes(id)) throw notFound();
  return id;
}

/** The conversation, if one of its two accounts is run by the caller (`as`: exactly that account). */
async function ownConversation(store: PrivateStore, wallet: string, v: unknown, as?: string): Promise<ConversationRow> {
  const [convo, mine] = await Promise.all([store.conversation(uuid(v)), store.managedAccounts(wallet)]);
  const sides = [convo?.participant_one_account_id, convo?.participant_two_account_id];
  if (!convo || !sides.some((id) => !!id && mine.includes(id) && (as === undefined || id === as))) throw notFound();
  return convo;
}

export const ACTIONS = [
  "profile", "profile_email", "inbox", "unread", "conversation", "conversation_open", "messages", "send", "read",
  "notifications", "notifications_unread", "notification_read", "notifications_read", "notification_delete",
  "mini_app_unread", "mini_app_read", "tip_thanks", "channel",
] as const;
export type PrivateAction = (typeof ACTIONS)[number];

export function isPrivateAction(v: unknown): v is PrivateAction {
  return (ACTIONS as readonly unknown[]).includes(v);
}

export async function runPrivateAction(
  store: PrivateStore, wallet: string, action: PrivateAction, b: Record<string, unknown>,
): Promise<unknown> {
  switch (action) {
    case "profile":
      return store.profile(wallet);
    case "profile_email": {
      const email = text(b.email, 320);
      if (!EMAIL_RE.test(email)) throw bad();
      await store.setEmail(wallet, email);
      return null;
    }

    case "inbox":
      return { rows: await store.inbox(await ownAccount(store, wallet, b.account_id)) };
    case "unread":
      return { count: await store.unread(await ownAccount(store, wallet, b.account_id)) };
    case "conversation":
      return ownConversation(store, wallet, b.conversation_id);
    case "conversation_open": {
      const me = await ownAccount(store, wallet, b.account_id);
      const peer = uuid(b.peer_account_id);
      if (peer === me) throw bad();
      if (!(await store.accountExists(peer))) throw notFound();
      return me < peer ? store.openConversation(me, peer) : store.openConversation(peer, me);
    }
    case "messages": {
      const convo = await ownConversation(store, wallet, b.conversation_id);
      const limit = typeof b.limit === "number" && Number.isInteger(b.limit) ? Math.min(Math.max(b.limit, 1), 100) : 50;
      if (b.before !== undefined && (typeof b.before !== "string" || Number.isNaN(Date.parse(b.before)))) throw bad();
      return { messages: await store.messages(convo.id, limit, b.before as string | undefined) };
    }
    case "send": {
      const me = uuid(b.account_id);
      const convo = await ownConversation(store, wallet, b.conversation_id, me);
      const sticker = b.sticker_reward_id == null ? null : uuid(b.sticker_reward_id);
      const content = typeof b.content === "string" ? b.content : "";
      if (content.length > MESSAGE_MAX) throw bad("Die Nachricht ist zu lang.");
      if (!content.trim() && !sticker) throw bad();
      return store.send({
        conversation_id: convo.id, sender_account_id: me, content, sticker_reward_id: sticker, payment: payment(b.payment),
      });
    }
    case "read": {
      const me = uuid(b.account_id);
      await store.markRead((await ownConversation(store, wallet, b.conversation_id, me)).id, me);
      return null;
    }

    case "notifications": {
      const page = b.page ?? 0;
      if (typeof page !== "number" || !Number.isInteger(page) || page < 0 || page > 10_000) throw bad();
      const rows = await store.notifications(wallet, page * NOTIFICATIONS_PAGE, NOTIFICATIONS_PAGE + 1);
      return { data: rows.slice(0, NOTIFICATIONS_PAGE), hasMore: rows.length > NOTIFICATIONS_PAGE };
    }
    case "notifications_unread":
      return { count: await store.notificationsUnread(wallet) };
    case "notification_read":
      await store.markNotificationRead(wallet, uuid(b.id));
      return null;
    case "notifications_read":
      await store.markNotificationsRead(wallet);
      return null;
    case "notification_delete":
      await store.deleteNotification(wallet, uuid(b.id));
      return null;
    case "mini_app_unread":
      return { slugs: await store.miniAppUnread(wallet) };
    case "mini_app_read":
      await store.markMiniAppRead(wallet, text(b.slug, 200));
      return null;
    case "tip_thanks": {
      const to = typeof b.to === "string" ? b.to.toLowerCase() : "";
      if (!WALLET_RE.test(to)) throw bad();
      const tip = { to, contextType: text(b.context_type, 60), contextId: text(b.context_id, 200) };
      if (!(await store.thankForTip(wallet, tip))) throw notFound();
      return null;
    }

    case "channel":
      return { topic: await store.channel(wallet) };
  }
}
