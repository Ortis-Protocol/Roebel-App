import { supabase } from './supabase';
import { callPrivate, type PrivateCallOptions } from './private-api';
import type { OrgSubType } from './types';

// ── Types ──────────────────────────────────────────────────────────

export interface Conversation {
  id: string;
  participant_one_account_id: string;
  participant_two_account_id: string;
  // Legacy wallet fields — still present in DB but unused by new code.
  participant_one?: string | null;
  participant_two?: string | null;
  created_at: string;
}

export interface MessageStickerRef {
  id: string;
  type: 'sticker' | 'animated_sticker';
  name: string;
  asset_url: string;
}

/** Aggregated emoji reaction on a message (XMTP rail). */
export interface MessageReaction {
  emoji: string;
  count: number;
  reactedByMe: boolean;
}

/** In-chat Röbel Münzen payment receipt (XMTP transactionReference). */
export interface MessagePayment {
  txHash: string;
  networkId: string;
  /** Decimal amount, e.g. 2.5 — rendered as "2,50 Röbel Münzen". */
  amount: number;
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_account_id: string;
  sender_address?: string | null; // legacy
  content: string;
  sticker_reward_id: string | null;
  sticker?: MessageStickerRef | null;
  created_at: string;
  // ── Additive, optional fields for the XMTP rail ──────────────────
  /** Which rail carried this message. Absent = supabase (legacy rows). */
  source?: 'supabase' | 'xmtp';
  reactions?: MessageReaction[];
  payment?: MessagePayment;
  delivery?: 'sending' | 'sent' | 'failed';
}

export interface ConversationWithLastMessage extends Conversation {
  // Peer (the OTHER participant relative to the caller's active account).
  peerAccountId: string;
  peerAccountType: 'personal' | 'organisation';
  peerSubType: OrgSubType | null;
  peerName: string;
  peerSlug: string | null;
  peerUsername: string | null;
  peerIsVerified: boolean;
  peerAvatarUrl: string | null;
  peerEquippedFrameUrl: string | null;
  // Legacy display fields kept so older render code keeps compiling.
  peerAddress: string;
  peerProfilePictureUrl: string | null;
  peerProfileFrameUrl?: string | null;
  lastMessage: Message | null;
  lastReadAt: string | null;
  hasUnread: boolean;
  // ── XMTP rail plumbing (personal peers only, null for orgs) ──────
  peerOwnerWallet: string | null;
  peerXmtpRegisteredAt: string | null;
}

// ── Helpers ────────────────────────────────────────────────────────

// Never render a wallet address as a display name. Some legacy `accounts.name`
// rows were defaulted to the owner wallet — strip those out at the UI boundary.
const WALLET_RE = /^0x[a-fA-F0-9]{40}$/;
export function safeDisplayName(
  name: string | null | undefined,
  username: string | null | undefined
): string {
  if (username && !WALLET_RE.test(username)) return username;
  if (name && !WALLET_RE.test(name)) return name;
  return 'Unbekannt';
}

// ── Queries ────────────────────────────────────────────────────────

export async function findOrCreateConversation(
  myAccountId: string,
  peerAccountId: string
): Promise<Conversation | null> {
  if (myAccountId === peerAccountId) return null;
  try {
    return await callPrivate<Conversation>(
      'conversation_open',
      { account_id: myAccountId, peer_account_id: peerAccountId },
      { interactive: true }
    );
  } catch (error) {
    console.error('findOrCreateConversation error:', error);
    return null;
  }
}

/** The two accounts of a conversation the signed-in person takes part in. */
export async function fetchConversation(conversationId: string): Promise<Conversation> {
  return callPrivate<Conversation>('conversation', { conversation_id: conversationId }, { interactive: true });
}

type AccountFields = {
  id: string;
  account_type: 'personal' | 'organisation';
  sub_type: OrgSubType | null;
  name: string;
  slug: string | null;
  avatar_url: string | null;
  is_verified: boolean;
};

type UserFields = {
  wallet_address: string;
  username: string | null;
  profile_picture_url: string | null;
  equipped_frame_asset_url: string | null;
  xmtp_registered_at: string | null;
};

type InboxRpcRow = {
  conversation: Conversation;
  peer_account: AccountFields | null;
  peer_user: UserFields | null;
  peer_wallet: string | null;
  last_message: Message | null;
  last_read_at: string | null;
};

function mapInboxRpcRow(
  row: InboxRpcRow,
  myAccountId: string
): ConversationWithLastMessage | null {
  const convo = row.conversation;
  const peerId =
    convo.participant_one_account_id === myAccountId
      ? convo.participant_two_account_id
      : convo.participant_one_account_id;
  if (!peerId || !row.peer_account) return null;

  const peerAccount = row.peer_account;
  const peerUser = row.peer_user;
  const lastMessage = row.last_message;
  const lastReadAt = row.last_read_at;

  const hasUnread =
    !!lastMessage &&
    lastMessage.sender_account_id !== myAccountId &&
    (!lastReadAt || new Date(lastMessage.created_at) > new Date(lastReadAt));

  return {
    ...convo,
    peerAccountId: peerId,
    peerAccountType: peerAccount.account_type,
    peerSubType: peerAccount.sub_type,
    peerName: peerAccount.name,
    peerSlug: peerAccount.slug,
    peerUsername: peerUser?.username ?? null,
    peerIsVerified: peerAccount.is_verified,
    peerAvatarUrl: peerUser?.profile_picture_url ?? peerAccount.avatar_url,
    peerEquippedFrameUrl: peerUser?.equipped_frame_asset_url ?? null,
    peerAddress: peerId,
    peerProfilePictureUrl: peerUser?.profile_picture_url ?? peerAccount.avatar_url,
    lastMessage,
    lastReadAt,
    hasUnread,
    peerOwnerWallet: row.peer_wallet?.toLowerCase() ?? null,
    peerXmtpRegisteredAt: peerUser?.xmtp_registered_at ?? null,
  } satisfies ConversationWithLastMessage;
}

/** Throws when the inbox could not be loaded, so callers keep what they already show. */
export async function fetchConversations(
  myAccountId: string,
  opts?: PrivateCallOptions
): Promise<ConversationWithLastMessage[]> {
  if (!myAccountId) return [];
  const { rows: raw } = await callPrivate<{ rows: InboxRpcRow[] }>('inbox', { account_id: myAccountId }, opts);
  const rows = raw
    .map((r) => mapInboxRpcRow(r, myAccountId))
    .filter((r): r is ConversationWithLastMessage => r !== null);
  rows.sort((a, b) => {
    const ta = a.lastMessage?.created_at ?? a.created_at;
    const tb = b.lastMessage?.created_at ?? b.created_at;
    return new Date(tb).getTime() - new Date(ta).getTime();
  });
  return rows;
}

export async function fetchMessages(
  conversationId: string,
  limit: number,
  beforeDate?: string,
  opts: PrivateCallOptions = { interactive: true }
): Promise<Message[]> {
  try {
    const { messages } = await callPrivate<{ messages: Message[] }>(
      'messages',
      { conversation_id: conversationId, limit, ...(beforeDate ? { before: beforeDate } : {}) },
      opts
    );
    return messages;
  } catch (error) {
    console.error('fetchMessages error:', error);
    return [];
  }
}

export async function sendMessage(
  conversationId: string,
  senderAccountId: string,
  content: string,
  stickerRewardId: string | null = null
): Promise<Message | null> {
  try {
    return await callPrivate<Message>(
      'send',
      { conversation_id: conversationId, account_id: senderAccountId, content, sticker_reward_id: stickerRewardId },
      { interactive: true }
    );
  } catch (error) {
    console.error('sendMessage error:', error);
    return null;
  }
}

/**
 * Röbel Münzen receipt on the Supabase rail. `content` is a readable fallback
 * (inbox preview, push body, app versions without the `payment` column).
 */
export async function sendPaymentMessage(
  conversationId: string,
  senderAccountId: string,
  payment: MessagePayment
): Promise<Message | null> {
  const amountLabel = payment.amount.toLocaleString('de-DE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  try {
    return await callPrivate<Message>(
      'send',
      { conversation_id: conversationId, account_id: senderAccountId, content: `🪙 ${amountLabel} Röbel Münzen`, payment },
      { interactive: true }
    );
  } catch (error) {
    console.error('sendPaymentMessage error:', error);
    return null;
  }
}

export async function markConversationRead(
  conversationId: string,
  accountId: string
): Promise<void> {
  try {
    await callPrivate('read', { conversation_id: conversationId, account_id: accountId });
  } catch (error) {
    console.error('markConversationRead error:', error);
  }
}

/** Throws when the count could not be loaded. */
export async function getUnreadCount(accountId: string): Promise<number> {
  return (await callPrivate<{ count: number }>('unread', { account_id: accountId })).count;
}

// ── Wallet → personal account resolver ─────────────────────────────
// Used by deep links that arrive with a peer wallet address (e.g. the
// marketplace "contact seller" CTA) so we can convert them to the
// account-keyed conversation model.
export async function fetchPersonalAccountIdByWallet(
  walletAddress: string
): Promise<string | null> {
  const normalized = walletAddress.toLowerCase();
  const { data, error } = await supabase
    .from('account_owners' as any)
    .select('account_id, accounts:account_id(id, account_type)')
    .eq('wallet_address', normalized);

  if (error || !data) return null;

  const rows = data as Array<{
    account_id: string;
    accounts: { id: string; account_type: 'personal' | 'organisation' } | null;
  }>;
  const personal = rows.find((r) => r.accounts?.account_type === 'personal');
  return personal?.account_id ?? null;
}

export interface MessagingContact {
  wallet: string;
  name: string;
  avatarUrl: string | null;
}

/**
 * People who activated private messages (users.xmtp_registered_at set),
 * newest first — the inbox's top row. Excludes the viewer's own wallet.
 */
export async function fetchMessagingContacts(
  myWallet: string | null,
  limit = 30
): Promise<MessagingContact[]> {
  const { data, error } = await supabase
    .from('users')
    .select('wallet_address, username, display_name, profile_picture_url, xmtp_registered_at')
    .not('xmtp_registered_at', 'is', null)
    .order('xmtp_registered_at', { ascending: false })
    .limit(limit + 1);
  if (error || !data) return [];
  const me = myWallet?.toLowerCase() ?? null;
  return (data as Array<{
    wallet_address: string;
    username: string | null;
    display_name: string | null;
    profile_picture_url: string | null;
  }>)
    .filter((u) => u.wallet_address.toLowerCase() !== me && (u.username || u.display_name))
    .slice(0, limit)
    .map((u) => ({
      wallet: u.wallet_address.toLowerCase(),
      name: safeDisplayName(u.display_name, u.username),
      avatarUrl: u.profile_picture_url,
    }));
}

// Owner/admin wallets of an account (lowercased, deduped) — used for XMTP
// addressing and DM push targeting. Personal accounts have exactly one.
export async function fetchAccountOwnerWallets(accountId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('account_owners' as any)
    .select('wallet_address, role')
    .eq('account_id', accountId);
  if (error || !data) return [];
  const rows = data as Array<{ wallet_address: string; role: string | null }>;
  return Array.from(
    new Set(
      rows
        .filter((r) => !r.role || r.role === 'owner' || r.role === 'admin')
        .map((r) => r.wallet_address.toLowerCase())
    )
  );
}

/**
 * Resolves an arbitrary wallet address to a messageable personal account,
 * creating a minimal extern shadow account ("Externer Kontakt") when the
 * wallet is unknown to Röbel. Powers the hidden address-paste flow in the
 * new-message search — the raw address is never rendered anywhere.
 */
export async function getOrCreateExternAccountForWallet(
  walletAddress: string
): Promise<string | null> {
  // Single SECURITY DEFINER RPC: account_owners.wallet_address has an FK into
  // users, so external wallets need a stub users row first — the RPC does all
  // three inserts atomically (migration 20260712_extern_contact_rpc.sql).
  const { data, error } = await supabase.rpc('create_extern_contact' as any, {
    p_wallet: walletAddress.toLowerCase(),
  });
  if (error || !data) {
    console.error('create_extern_contact failed:', error);
    return null;
  }
  return data as string;
}

// Hydrate a Message (XMTP rail) with its joined sticker reward when applicable.
export async function hydrateMessageSticker(msg: Message): Promise<Message> {
  if (!msg.sticker_reward_id) return msg;
  const { data } = await supabase
    .from('lootbox_rewards')
    .select('id, type, name, asset_url')
    .eq('id', msg.sticker_reward_id)
    .maybeSingle();
  if (data) return { ...msg, sticker: data as MessageStickerRef };
  return msg;
}
