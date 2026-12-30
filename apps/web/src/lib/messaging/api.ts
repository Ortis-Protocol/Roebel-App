import { supabase } from "../supabase";
import { callPrivate } from "../private/client";
import type {
  Conversation,
  Message,
  ConversationWithMeta,
  PeerAccountMeta,
} from "./types";

/** Find or create the 1:1 conversation between two accounts; the caller runs the first one. */
export async function getOrCreateConversation(
  myAccountId: string,
  peerAccountId: string
): Promise<Conversation> {
  if (myAccountId === peerAccountId) {
    throw new Error("Cannot create conversation with yourself");
  }
  return callPrivate<Conversation>("conversation_open", {
    account_id: myAccountId,
    peer_account_id: peerAccountId,
  });
}

/** Row of the `inbox` action (get_conversations_inbox plus the unread count). */
type InboxRow = {
  conversation: Conversation;
  peer_account: AccountRow | null;
  peer_user: { username: string | null } | null;
  peer_wallet: string | null;
  last_message: Message | null;
  unread_count: number;
};

type AccountRow = {
  id: string;
  account_type: "personal" | "organisation";
  name: string;
  slug: string | null;
  avatar_url: string | null;
  is_verified: boolean;
};

/**
 * Get all conversations for the given account, with peer metadata and a
 * single-row last-message preview per conversation.
 */
export async function getConversationsForUser(
  accountId: string
): Promise<ConversationWithMeta[]> {
  if (!accountId) return [];

  const { rows } = await callPrivate<{ rows: InboxRow[] }>("inbox", { account_id: accountId });
  const results: ConversationWithMeta[] = [];
  for (const row of rows) {
    const convo = row.conversation;
    const peerId =
      convo.participant_one_account_id === accountId
        ? convo.participant_two_account_id
        : convo.participant_one_account_id;
    if (!peerId) continue;
    const peer: PeerAccountMeta | null = row.peer_account && {
      accountId: peerId,
      accountType: row.peer_account.account_type,
      name: row.peer_account.name,
      slug: row.peer_account.slug,
      avatarUrl: row.peer_account.avatar_url,
      username: row.peer_user?.username ?? null,
      isVerified: row.peer_account.is_verified,
      walletAddress: row.peer_wallet,
    };
    results.push({
      conversation: convo,
      peerAccountId: peerId,
      peer,
      lastMessage: row.last_message?.content ?? null,
      lastMessageTime: row.last_message ? new Date(row.last_message.created_at) : null,
      unreadCount: row.unread_count,
    });
  }

  results.sort((a, b) => {
    if (!a.lastMessageTime && !b.lastMessageTime) return 0;
    if (!a.lastMessageTime) return 1;
    if (!b.lastMessageTime) return -1;
    return b.lastMessageTime.getTime() - a.lastMessageTime.getTime();
  });

  return results;
}

/** The newest messages of a conversation, oldest first. */
export async function getMessages(
  conversationId: string,
  limit = 100
): Promise<Message[]> {
  const { messages } = await callPrivate<{ messages: Message[] }>("messages", { conversation_id: conversationId, limit });
  return messages.reverse();
}

/** Send a message in a conversation as the given account. */
export async function sendMessage(
  conversationId: string,
  senderAccountId: string,
  content: string
): Promise<Message> {
  return callPrivate<Message>("send", { conversation_id: conversationId, account_id: senderAccountId, content });
}

/** Mark a conversation as read for the given account. */
export async function markConversationRead(
  conversationId: string,
  accountId: string
): Promise<void> {
  try {
    await callPrivate("read", { conversation_id: conversationId, account_id: accountId });
  } catch (error) {
    console.warn("Error marking conversation as read:", error);
  }
}

/** Get total unread message count for an account across all conversations. */
export async function getUnreadCount(accountId: string): Promise<number> {
  if (!accountId) return 0;
  try {
    return (await callPrivate<{ count: number }>("unread", { account_id: accountId })).count;
  } catch (error) {
    console.warn("Error getting unread count:", error);
    return 0;
  }
}

/**
 * Resolve a wallet address to its personal account id. Used by deep-links
 * (e.g. marketplace "contact seller") that arrive with a peer wallet rather
 * than an account_id.
 */
export async function findPersonalAccountIdByWallet(
  walletAddress: string
): Promise<string | null> {
  const normalized = walletAddress.toLowerCase();
  const { data, error } = await supabase
    .from("account_owners")
    .select("account_id, accounts:account_id(id, account_type)")
    .eq("wallet_address", normalized);

  if (error || !data) return null;

  type Row = {
    account_id: string;
    accounts:
      | { id: string; account_type: "personal" | "organisation" }
      | { id: string; account_type: "personal" | "organisation" }[]
      | null;
  };
  const rows = data as unknown as Row[];
  const personal = rows.find((r) => {
    const acc = Array.isArray(r.accounts) ? r.accounts[0] : r.accounts;
    return acc?.account_type === "personal";
  });
  return personal?.account_id ?? null;
}
