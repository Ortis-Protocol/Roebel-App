import type { SupabaseClient } from "@supabase/supabase-js";
import type { ConversationRow, PrivateStore } from "./core";
import { isMissingTable, readPrivateFields, writeEmail } from "./fields";

const MESSAGE_SELECT = "*, sticker:lootbox_rewards!sticker_reward_id(id, type, name, asset_url)";

function must<T>(res: { data: T; error: { message: string; code?: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

type InboxRow = {
  conversation: { id: string };
  last_read_at: string | null;
  unread_count?: number;
};

/** Service-role store behind /api/me. Every call is already authorised by core.ts. */
export function supabasePrivateStore(admin: SupabaseClient): PrivateStore {
  // One request asks for this at most twice; keep it for the life of the store.
  const managed = new Map<string, Promise<string[]>>();

  const findPair = async (a: string, b: string): Promise<ConversationRow | null> => {
    const rows = must(await admin.from("conversations").select("*").or(
      `and(participant_one_account_id.eq.${a},participant_two_account_id.eq.${b}),` +
      `and(participant_one_account_id.eq.${b},participant_two_account_id.eq.${a})`,
    ).order("created_at", { ascending: true }).limit(1));
    return ((rows as ConversationRow[] | null) ?? [])[0] ?? null;
  };

  // The unique key (conversation_id, account_id) is partial, so an upsert cannot name it.
  const addMarker = async (conversationId: string, accountId: string) => {
    const { error } = await admin.from("conversation_participants")
      .insert({ conversation_id: conversationId, wallet_address: accountId, account_id: accountId });
    if (error && error.code !== "23505") throw new Error(error.message);
  };

  return {
    profile: (wallet) => readPrivateFields(admin, wallet),
    setEmail: (wallet, email) => writeEmail(admin, wallet, email),

    managedAccounts(wallet) {
      let p = managed.get(wallet);
      if (!p) {
        p = (async () => {
          const rows = must(await admin.from("account_owners").select("account_id, role").ilike("wallet_address", wallet));
          return ((rows ?? []) as { account_id: string; role: string | null }[])
            .filter((r) => !r.role || r.role === "owner" || r.role === "admin")
            .map((r) => String(r.account_id).toLowerCase());
        })();
        managed.set(wallet, p);
      }
      return p;
    },

    async conversation(id) {
      return must(await admin.from("conversations").select("*").eq("id", id).maybeSingle()) as ConversationRow | null;
    },

    async inbox(accountId) {
      const rows = (must(await admin.rpc("get_conversations_inbox", { p_account_id: accountId })) ?? []) as InboxRow[];
      if (rows.length === 0) return rows;
      const incoming = (must(await admin.from("direct_messages").select("conversation_id, created_at")
        .in("conversation_id", rows.map((r) => r.conversation.id)).neq("sender_account_id", accountId)
        .order("created_at", { ascending: false }).limit(1000)) ?? []) as { conversation_id: string; created_at: string }[];
      return rows.map((r) => ({
        ...r,
        unread_count: incoming.filter((m) => m.conversation_id === r.conversation.id
          && (!r.last_read_at || Date.parse(m.created_at) > Date.parse(r.last_read_at))).length,
      }));
    },

    async unread(accountId) {
      return Number(must(await admin.rpc("get_unread_count", { p_account_id: accountId })) ?? 0);
    },

    async accountExists(id) {
      return !!must(await admin.from("accounts").select("id").eq("id", id).maybeSingle());
    },

    async openConversation(first, second) {
      // Old pairs are stored in either order, some more than once: the oldest one counts.
      let convo = await findPair(first, second);
      if (!convo) {
        const made = await admin.from("conversations").insert({
          participant_one: first, participant_two: second,
          participant_one_account_id: first, participant_two_account_id: second,
        }).select("*").single();
        // 23505: the other side opened it at the same moment.
        if (made.error && made.error.code !== "23505") throw new Error(made.error.message);
        convo = made.error ? await findPair(first, second) : (made.data as ConversationRow);
        if (!convo) throw new Error("conversation not found after insert");
      }
      // Read markers, one per account; an existing marker stays as it is.
      for (const id of [first, second]) await addMarker(convo.id, id);
      return convo;
    },

    async messages(conversationId, limit, before) {
      let q = admin.from("direct_messages").select(MESSAGE_SELECT).eq("conversation_id", conversationId);
      if (before) q = q.lt("created_at", before);
      return must(await q.order("created_at", { ascending: false }).limit(limit)) ?? [];
    },

    async send(row) {
      const { payment, ...rest } = row;
      return must(await admin.from("direct_messages")
        .insert({ ...rest, sender_address: row.sender_account_id, ...(payment ? { payment } : {}) })
        .select(MESSAGE_SELECT).single());
    },

    async markRead(conversationId, accountId) {
      const now = new Date().toISOString();
      const changed = must(await admin.from("conversation_participants").update({ last_read_at: now })
        .eq("conversation_id", conversationId).eq("account_id", accountId).select("id")) ?? [];
      if (changed.length === 0) await addMarker(conversationId, accountId);
    },

    async notifications(wallet, offset, limit) {
      return must(await admin.from("notifications").select("*").eq("recipient_wallet", wallet)
        .order("created_at", { ascending: false }).range(offset, offset + limit - 1)) ?? [];
    },

    async notificationsUnread(wallet) {
      const { count, error } = await admin.from("notifications").select("id", { count: "exact", head: true })
        .eq("recipient_wallet", wallet).eq("is_read", false);
      if (error) throw new Error(error.message);
      return count ?? 0;
    },

    async markNotificationRead(wallet, id) {
      must(await admin.from("notifications").update({ is_read: true }).eq("recipient_wallet", wallet).eq("id", id));
    },

    // Invitations stay unread until they are accepted or declined.
    async markNotificationsRead(wallet) {
      must(await admin.from("notifications").update({ is_read: true })
        .eq("recipient_wallet", wallet).eq("is_read", false).neq("type", "org_invite"));
    },

    async deleteNotification(wallet, id) {
      must(await admin.from("notifications").delete().eq("recipient_wallet", wallet).eq("id", id));
    },

    async miniAppUnread(wallet) {
      const rows = (must(await admin.from("notifications").select("metadata").eq("recipient_wallet", wallet)
        .eq("type", "mini_app").eq("is_read", false).limit(500)) ?? []) as { metadata: { slug?: unknown } | null }[];
      return [...new Set(rows.map((r) => r.metadata?.slug).filter((s): s is string => typeof s === "string"))];
    },

    async markMiniAppRead(wallet, slug) {
      must(await admin.from("notifications").update({ is_read: true }).eq("recipient_wallet", wallet)
        .eq("type", "mini_app").eq("is_read", false).eq("metadata->>slug", slug));
    },

    async thankForTip(wallet, { to, contextType, contextId }) {
      const tips = (must(await admin.from("muenzen_tips").select("id, amount_atto").ilike("from_wallet", wallet).ilike("to_wallet", to)
        .eq("context_type", contextType).eq("context_id", contextId)
        .order("created_at", { ascending: false }).limit(1)) ?? []) as { id: string; amount_atto: string | number }[];
      const tip = tips[0];
      if (!tip) return false;
      // One notification per tip, however often the app asks.
      const sent = must(await admin.from("notifications").select("id").eq("recipient_wallet", to)
        .eq("type", "muenzen_tip").eq("metadata->>tip_id", tip.id).limit(1)) ?? [];
      if (sent.length > 0) return true;
      const amount = (Number(tip.amount_atto) / 1e18).toLocaleString("de-DE", { maximumFractionDigits: 2 });
      must(await admin.from("notifications").insert({
        recipient_wallet: to,
        type: "muenzen_tip",
        title: "Danke für deine Geschichte! 💛",
        body: `Du hast ${amount} Röbel Münzen erhalten.`,
        metadata: { context_type: contextType, context_id: contextId, tip_id: tip.id },
      }));
      return true;
    },

    async channel(wallet) {
      const read = () => admin.from("private_channels").select("topic").eq("wallet_address", wallet).maybeSingle();
      const found = await read();
      if (isMissingTable(found.error)) return null;
      const topic = (must(found) as { topic: string } | null)?.topic;
      if (topic) return `me:${topic}`;
      must(await admin.from("private_channels")
        .upsert({ wallet_address: wallet }, { onConflict: "wallet_address", ignoreDuplicates: true }));
      const made = must(await read()) as { topic: string } | null;
      return made ? `me:${made.topic}` : null;
    },
  };
}
