import { describe, expect, it } from "vitest";
import { verifyEvent } from "../src/lib/verify";
import { event, newKey } from "./helpers";

describe("verifyEvent", () => {
  const me = newKey();
  const ev = event(me.secret, 1, 1_800_000_000, [["t", "müritz"]], "Grüße aus Röbel ⛵\n\"zitiert\"");

  it("accepts an untouched event", () => expect(verifyEvent(ev)).toBe(true));

  it.each([
    ["content", { content: ev.content + "x" }],
    ["tags", { tags: [["t", "berlin"]] }],
    ["date", { created_at: ev.created_at + 1 }],
    ["kind", { kind: 7 }],
    ["author", { pubkey: newKey().pub }],
    ["signature", { sig: "0".repeat(128) }],
    ["malformed id", { id: "nope" }],
  ])("rejects a changed %s", (_name, change) => expect(verifyEvent({ ...ev, ...change })).toBe(false));
});
