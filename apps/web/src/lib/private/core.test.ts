import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTIONS, PrivateError, runPrivateAction, type NewMessage, type PrivateAction, type PrivateStore } from "./core";

const ME = "0x" + "a".repeat(40);
const OTHER = "0x" + "b".repeat(40);
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const MINE = id(1), PEER = id(2), THIRD = id(3), CONVO = id(7), FOREIGN = id(8);

function setup() {
  const calls: unknown[][] = [];
  const log = (name: string, result: unknown = undefined) => async (...a: unknown[]) => { calls.push([name, ...a]); return result; };
  const store = {
    profile: log("profile", { email: "a@b.de", phone_number: null }),
    setEmail: log("setEmail"),
    managedAccounts: async (w: string) => (w === ME ? [MINE] : w === OTHER ? [PEER] : []),
    conversation: async (c: string) =>
      c === CONVO ? { id: CONVO, participant_one_account_id: MINE, participant_two_account_id: PEER }
      : c === FOREIGN ? { id: FOREIGN, participant_one_account_id: PEER, participant_two_account_id: THIRD } : null,
    inbox: log("inbox", []), unread: log("unread", 2),
    accountExists: async (a: string) => a !== id(9),
    openConversation: log("openConversation", { id: CONVO }),
    messages: log("messages", []), send: log("send", { id: id(5) }), markRead: log("markRead"),
    notifications: log("notifications", Array.from({ length: 21 }, (_, i) => i)),
    notificationsUnread: log("notificationsUnread", 3),
    markNotificationRead: log("markNotificationRead"), markNotificationsRead: log("markNotificationsRead"),
    deleteNotification: log("deleteNotification"), miniAppUnread: log("miniAppUnread", []), markMiniAppRead: log("markMiniAppRead"),
    thankForTip: async (_w: string, t: { contextId: string }) => t.contextId === "known",
    channel: log("channel", "me:x"),
  } as unknown as PrivateStore;
  return { calls, run: (a: PrivateAction, b: Record<string, unknown> = {}, w = ME) => runPrivateAction(store, w, a, b) };
}

const status = (s: number) => (e: unknown) => e instanceof PrivateError && e.status === s;

test("another person's inbox, thread, sends and read markers are refused", async () => {
  const { calls, run } = setup();
  for (const [a, b] of [
    ["inbox", { account_id: PEER }], ["unread", { account_id: PEER }],
    ["conversation", { conversation_id: FOREIGN }], ["messages", { conversation_id: FOREIGN }],
    ["conversation_open", { account_id: PEER, peer_account_id: MINE }],
    ["send", { conversation_id: FOREIGN, account_id: MINE, content: "hi" }],
    // own conversation, but writing as the other side
    ["send", { conversation_id: CONVO, account_id: PEER, content: "hi" }],
    ["read", { conversation_id: CONVO, account_id: PEER }],
  ] as [PrivateAction, Record<string, unknown>][]) {
    await assert.rejects(run(a, b), status(404), a);
  }
  assert.deepEqual(calls, []);
});

test("an unknown conversation answers exactly like a foreign one", async () => {
  const { run } = setup();
  const read = (c: string) => run("messages", { conversation_id: c }).catch((e: PrivateError) => [e.status, e.code, e.message]);
  assert.deepEqual(await read(id(6)), await read(FOREIGN));
});

test("both sides of a conversation can read it, a stranger cannot", async () => {
  const { run } = setup();
  await run("messages", { conversation_id: CONVO });
  await run("messages", { conversation_id: CONVO }, OTHER);
  await assert.rejects(run("messages", { conversation_id: CONVO }, "0x" + "c".repeat(40)), status(404));
});

test("the wallet is the session's, whatever the body says", async () => {
  const { calls, run } = setup();
  await run("profile", { wallet: OTHER });
  await run("notifications", { wallet: OTHER, recipient_wallet: OTHER });
  await run("notification_read", { id: id(4), wallet: OTHER });
  await run("notification_delete", { id: id(4), wallet: OTHER });
  await run("channel", { wallet: OTHER });
  assert.ok(calls.every((c) => c[1] === ME));
});

test("send stores only checked fields", async () => {
  const { calls, run } = setup();
  await run("send", { conversation_id: CONVO, account_id: MINE, content: "Hallo", sender_account_id: PEER, created_at: "1999" });
  const row = calls[0][1] as NewMessage;
  assert.deepEqual(row, { conversation_id: CONVO, sender_account_id: MINE, content: "Hallo", sticker_reward_id: null, payment: null });
  await assert.rejects(run("send", { conversation_id: CONVO, account_id: MINE, content: "  " }), status(400));
  await assert.rejects(run("send", { conversation_id: CONVO, account_id: MINE, content: "x", payment: { amount: -1 } }), status(400));
  await assert.rejects(run("send", { conversation_id: CONVO, account_id: MINE, content: "x".repeat(10_001) }), status(400));
});

test("a conversation is opened with the two ids in order, never with oneself or nobody", async () => {
  const { calls, run } = setup();
  await run("conversation_open", { account_id: MINE, peer_account_id: PEER });
  await run("conversation_open", { account_id: PEER, peer_account_id: MINE }, OTHER);
  assert.deepEqual(calls, [["openConversation", MINE, PEER], ["openConversation", MINE, PEER]]);
  await assert.rejects(run("conversation_open", { account_id: MINE, peer_account_id: MINE }), status(400));
  await assert.rejects(run("conversation_open", { account_id: MINE, peer_account_id: id(9) }), status(404));
});

test("input that would reach a query filter is checked", async () => {
  const { run } = setup();
  await assert.rejects(run("messages", { conversation_id: `${CONVO},id.neq.x` }), status(400));
  await assert.rejects(run("messages", { conversation_id: CONVO, before: "x" }), status(400));
  await assert.rejects(run("notifications", { page: -1 }), status(400));
  await assert.rejects(run("notification_read", { id: "1" }), status(400));
  await assert.rejects(run("profile_email", { email: "nope" }), status(400));
  await assert.rejects(run("tip_thanks", { to: "x", context_type: "story", context_id: "known" }), status(400));
});

test("notifications page, and thanks only for a recorded tip", async () => {
  const { run } = setup();
  const page = (await run("notifications", { page: 1 })) as { data: unknown[]; hasMore: boolean };
  assert.equal(page.data.length, 20);
  assert.equal(page.hasMore, true);
  await run("tip_thanks", { to: OTHER, context_type: "story", context_id: "known" });
  await assert.rejects(run("tip_thanks", { to: OTHER, context_type: "story", context_id: "made up" }), status(404));
});

test("every listed action is handled", async () => {
  const { run } = setup();
  const body = {
    account_id: MINE, peer_account_id: PEER, conversation_id: CONVO, content: "x", id: id(4), slug: "s", email: "a@b.de",
    to: OTHER, context_type: "story", context_id: "known",
  };
  for (const a of ACTIONS) assert.notEqual(await run(a, body), undefined, a);
});
