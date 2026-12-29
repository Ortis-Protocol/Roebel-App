import { afterEach, describe, expect, it, vi } from "vitest";
import { client } from "../src/lib/record";
import { event, grant, newKey } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

/** Browsers throw "Illegal invocation" when fetch runs as a method of another object. */
function stubIndex(answer: (url: URL) => unknown[]) {
  vi.stubGlobal("fetch", function (this: unknown, input: string) {
    if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
    return Promise.resolve(new Response(JSON.stringify({ events: answer(new URL(input)) })));
  });
}

describe("client", () => {
  const me = newKey();

  it("calls fetch the way a browser accepts and drops forged events", async () => {
    const real = event(me.secret, 1, 1_800_000_000);
    stubIndex(() => [real, { ...real, content: "forged" }]);
    expect(await client.events({ kinds: [1] })).toEqual([real]);
  });

  it("does not believe a forged grant", async () => {
    const app = newKey();
    const now = 1_800_000_000;
    const post = event(app.secret, 1, now, [["onbehalf", me.pub]]);
    const real = grant(me.secret, app.pub, { from: now - 60, until: now + 100, createdAt: now });
    const forged = { ...grant(app.secret, app.pub, { from: now - 60, until: now + 100, createdAt: now }), pubkey: me.pub };
    let grants: unknown[] = [forged];
    stubIndex((url) => (url.searchParams.get("kinds") === "32120" ? grants : [post]));
    expect(await client.events({ kinds: [1] })).toEqual([]);
    grants = [real];
    expect((await client.events({ kinds: [1] }))[0].pubkey).toBe(me.pub);
  });
});
