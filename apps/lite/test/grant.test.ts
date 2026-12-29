import { buildEvent, connectLink, getConversationKey, nip44Decrypt, nip44Encrypt, verifyEvent, type NostrEvent } from "@ortis-protocol/nostr";
import { describe, expect, it } from "vitest";
import { askForGrant, usableGrant, type HandshakeRelay } from "../src/lib/grant";
import { grant, newKey } from "./helpers";

type Reply = (template: { kind: number; tags: string[][]; content: string }) => { result?: string; error?: string };

/** The approval exchange against a minimal member's client, over a relay in memory. */
function handshake(opts: { reply?: Reply; echo?: string; timeoutMs?: number; signal?: { cancelled: boolean } } = {}) {
  const app = newKey();
  const member = newKey();
  const secret = "link-secret";
  const seal = getConversationKey(member.secret, app.pub);
  const asked: string[] = [];
  let toApp: (ev: NostrEvent) => void = () => {};
  const send = (payload: object) =>
    toApp(buildEvent(member.secret, 24133, nip44Encrypt(JSON.stringify(payload), seal), { tags: [["p", app.pub]] }));
  const sign = (t: { kind: number; tags: string[][]; content: string }, by = member.secret) =>
    JSON.stringify(buildEvent(by, t.kind, t.content, { tags: t.tags }));

  const relay: HandshakeRelay = {
    subscribe: (_filter, onEvent) => {
      toApp = onEvent;
      queueMicrotask(() => send({ id: "hello", result: opts.echo ?? secret }));
      return () => {};
    },
    publish: async (ev) => {
      expect(verifyEvent(ev)).toBe(true);
      const rpc = JSON.parse(nip44Decrypt(ev.content, seal)) as { id: string; method: string; params: string[] };
      asked.push(rpc.method);
      const template = JSON.parse(rpc.params[0]);
      send({ id: rpc.id, ...(opts.reply ?? ((t) => ({ result: sign(t) })))(template) });
      return { ok: true, message: "" };
    },
  };
  const outcome = askForGrant({
    appSecretKey: app.secret, secret, name: "Ortis Lite", url: "https://lite.example", relay,
    timeoutMs: opts.timeoutMs ?? 2000, pollMs: 5, signal: opts.signal,
  });
  return { outcome, app, member, asked, sign };
}

describe("askForGrant", () => {
  it("returns the grant the member signed, for posts and reactions, at most 90 days", async () => {
    const h = handshake();
    const out = await h.outcome;
    if (out.status !== "granted") throw new Error(out.status);
    expect(out.member).toBe(h.member.pub);
    expect(h.asked).toEqual(["sign_event"]);
    const all = (name: string) => out.event.tags.filter((t) => t[0] === name).map((t) => t[1]);
    expect(all("k")).toEqual(["1", "7"]);
    expect(all("d")).toEqual([h.app.pub]);
    expect(Number(all("until")[0]) - Date.now() / 1000).toBeLessThanOrEqual(90 * 86400 + 1);
  });

  it("reports a no", async () => expect(await handshake({ reply: () => ({ error: "declined" }) }).outcome).toMatchObject({ status: "declined" }));

  it("does not accept a grant for another key", async () => {
    const stranger = newKey().pub;
    const h = handshake({ reply: (t) => ({ result: h.sign({ ...t, tags: t.tags.map((x) => (x[0] === "d" || x[0] === "p" ? [x[0], stranger] : x)) }) }) });
    expect(await h.outcome).toEqual({ status: "bad-answer", reason: "other-key" });
  });

  it("does not accept a grant someone else signed", async () => {
    const h = handshake({ reply: (t) => ({ result: h.sign(t, newKey().secret) }) });
    expect(await h.outcome).toEqual({ status: "bad-answer", reason: "wrong-member" });
  });

  it("does not accept a grant without the kinds it asked for", async () => {
    const h = handshake({ reply: (t) => ({ result: h.sign({ ...t, tags: t.tags.filter((x) => x[0] !== "k" || x[1] !== "7") }) }) });
    expect(await h.outcome).toEqual({ status: "bad-answer", reason: "kinds-missing" });
  });

  it("does not accept a grant whose text was changed after signing", async () => {
    const h = handshake({ reply: (t) => ({ result: JSON.stringify({ ...JSON.parse(h.sign(t)), content: "x" }) }) });
    expect(await h.outcome).toEqual({ status: "bad-answer", reason: "bad-signature" });
  });

  it("ignores an answer that does not know the link's secret", async () => {
    const h = handshake({ echo: "guessed", timeoutMs: 150 });
    expect(await h.outcome).toMatchObject({ status: "timeout" });
    expect(h.asked).toEqual([]);
  });

  it("can be cancelled", async () => {
    const signal = { cancelled: false };
    const h = handshake({ echo: "guessed", signal });
    signal.cancelled = true;
    expect(await h.outcome).toEqual({ status: "cancelled" });
  });
});

it("a stored grant stops working when it ends or is ended", () => {
  const app = newKey();
  const member = newKey();
  const window = { from: 1000, until: 2000, createdAt: 1000 };
  const check = (o: object, now: number) => usableGrant(grant(member.secret, app.pub, { ...window, ...o }), app.pub, now);
  expect(check({}, 1999)).toMatchObject({ member: member.pub, until: 2000 });
  expect(check({}, 2000)).toEqual({ problem: "already-over" });
  expect(check({ ended: 1500 }, 1500)).toEqual({ problem: "already-over" });
});

it("the link escapes its values", () => {
  const uri = new URL(connectLink({ appKey: "a".repeat(64), relay: "wss://r.example/?x=1&y=2", secret: "s", name: "Ortis & Co", url: "https://lite.example" }));
  expect(uri.searchParams.get("relay")).toBe("wss://r.example/?x=1&y=2");
  expect(uri.searchParams.get("name")).toBe("Ortis & Co");
});
