// npx tsx --test src/lib/chat/agent/keys.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { buildAppKeyGrantEvent, checkDelegatedEvent, getPublicKeyHex, verifyEvent } from "@ortis-protocol/nostr";
import { effectiveState, grantName, grantProblem, recordedState, signAgentPost } from "./keys";

const key = (n: number) => new Uint8Array(32).fill(n);
const MEMBER = key(1), AGENT = key(2);
const member = getPublicKeyHex(MEMBER), appKey = getPublicKeyHex(AGENT);
const NOW = 1_800_000_000, DAY = 86_400;
const grant = (over: Record<string, unknown> = {}, by = MEMBER, createdAt = NOW) =>
  buildAppKeyGrantEvent(by, { appKey, kinds: [1], from: NOW - 60, until: NOW + 90 * DAY, name: "Mecky (KI)", ...over }, { createdAt });
const want = { member, appKey };

test("only the grant that was asked for is accepted", () => {
  assert.equal(grantProblem(grant(), want, NOW), null);
  assert.equal(grantProblem(grant({}, key(3)), want, NOW), "other-member");
  assert.equal(grantProblem(grant({ appKey: getPublicKeyHex(key(4)) }), want, NOW), "other-key");
  assert.equal(grantProblem(grant({ kinds: [1, 7] }), want, NOW), "kinds");
  assert.equal(grantProblem(grant({ until: NOW + 400 * DAY }), want, NOW), "too-long");
  assert.equal(grantProblem(grant({ until: NOW - 10 }), want, NOW), "over");
  assert.equal(grantProblem(grant({ ended: NOW }), want, NOW), "over");
  assert.equal(grantProblem({ ...grant(), content: "x" }, want, NOW), "bad-signature");
  for (const bad of [null, "x", {}, { ...grant(), tags: [[1]] }, { ...grant(), tags: "d" }]) assert.equal(grantProblem(bad, want, NOW), "shape");
});

test("the newest version on the record decides", () => {
  const stopped = grant({ ended: NOW + 5 }, MEMBER, NOW + 5);
  assert.equal(recordedState([], member, appKey), "missing");
  assert.equal(recordedState([grant()], member, appKey), "running");
  assert.equal(recordedState([stopped, grant()], member, appKey), "ended");
  assert.equal(recordedState([grant({}, key(3))], member, appKey), "missing");
});

test("effective state: a fresh grant may be missing, an outage never ends anything", () => {
  const at = NOW * 1000;
  const row = { status: "active" as const, granted_until: new Date(at + 1e9).toISOString(), granted_at: new Date(at - 60_000).toISOString() };
  const old = { ...row, granted_at: new Date(at - 3_600_000).toISOString() };
  assert.equal(effectiveState(null, "unknown", at), "none");
  assert.equal(effectiveState({ ...row, status: "pending" }, "unknown", at), "none");
  assert.equal(effectiveState(row, "missing", at), "active");
  assert.equal(effectiveState(old, "missing", at), "ended");
  assert.equal(effectiveState(old, "unknown", at), "active");
  assert.equal(effectiveState(old, "ended", at), "ended");
  assert.equal(effectiveState({ ...old, granted_until: new Date(at - 1).toISOString() }, "running", at), "expired");
});

test("a signed post is valid under the grant, names the person and says a machine wrote it", () => {
  const e = signAgentPost(AGENT, member, { content: "Hallo", media: ["https://x/y.jpg"], placeAgs: "13071124" }, NOW);
  assert.ok(verifyEvent(e));
  assert.equal(e.pubkey, appKey);
  assert.equal(e.content, "Hallo\n\nhttps://x/y.jpg");
  assert.deepEqual(e.tags.filter((t) => ["onbehalf", "netizen_agent", "l"].includes(t[0])).map((t) => t[1]).sort(), [member, "personal", "13071124"].sort());
  assert.equal(checkDelegatedEvent(e, grant()).valid, true);
});

test("the name always says that it is a machine", () => {
  assert.equal(grantName("Mecky"), "Mecky (KI)");
  assert.equal(grantName(" \u202eBürger\nmeister "), "Bürger meister (KI)");
  assert.equal(grantName(""), "Assistent (KI)");
  assert.ok([...grantName("x".repeat(99))].length <= 40);
});
