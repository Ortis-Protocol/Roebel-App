import type { RecordEvent } from "@ortis-protocol/record-client";
import { describe, expect, it } from "vitest";
import { appNameOf, resolveDelegated, signerOf } from "../src/lib/delegation";
import { event, grant, newKey } from "./helpers";

/** OSP-16 section 3.1. */
describe("resolveDelegated", () => {
  const app = newKey();
  const member = newKey();
  const other = newKey();
  const now = 1_800_000_000;
  const window = { from: now - 60, until: now + 1000, createdAt: now };
  const good = grant(member.secret, app.pub, window);
  const stopped = grant(member.secret, app.pub, { ...window, ended: now + 10, createdAt: now + 10 });
  const post = (o: { kind?: number; member?: string; at?: number; tags?: string[][] } = {}) =>
    event(app.secret, o.kind ?? 1, o.at ?? now, o.tags ?? [["onbehalf", o.member ?? member.pub]]);
  const resolve = (ev: RecordEvent, grants: RecordEvent[]) => resolveDelegated([ev], async () => grants);

  it("shows a covered event as the member's and remembers app and key", async () => {
    const ev = post();
    const [out] = await resolve(ev, [good]);
    expect(out.pubkey).toBe(member.pub);
    expect(appNameOf(ev.id)).toBe("Ortis Lite");
    expect(signerOf(ev.id)).toBe(app.pub);
  });

  it("keeps what was written before a stop", async () => expect(await resolve(post(), [good, stopped])).toHaveLength(1));
  it("lets an app key delete without a grant for kind 5", async () => expect(await resolve(post({ kind: 5 }), [good])).toHaveLength(1));

  it.each<[string, RecordEvent, RecordEvent[]]>([
    ["without a grant", post(), []],
    ["of a kind that was not granted", post({ kind: 1111 }), [good]],
    ["naming a member who granted nothing", post({ member: other.pub }), [good]],
    ["after the end date", post({ at: now + 1000 }), [good]],
    ["before the start", post({ at: now - 61 }), [good]],
    ["after a stop", post({ at: now + 20 }), [good, stopped]],
    ["with two onbehalf tags", post({ tags: [["onbehalf", member.pub], ["onbehalf", other.pub]] }), [good]],
    ["with a malformed onbehalf tag", post({ tags: [["onbehalf", member.pub, "extra"]] }), [good]],
    ["under a grant that lists a forbidden kind", post(), [grant(member.secret, app.pub, { ...window, kinds: [1, 3] })]],
  ])("drops an event %s", async (_name, ev, grants) => expect(await resolve(ev, grants)).toHaveLength(0));

  it("leaves ordinary events alone and asks for no grants", async () => {
    const plain = event(member.secret, 1, now);
    const out = await resolveDelegated([plain], () => Promise.reject(new Error("must not be called")));
    expect(out).toEqual([plain]);
  });
});
