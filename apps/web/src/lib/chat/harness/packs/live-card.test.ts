import { test } from "node:test";
import assert from "node:assert/strict";
import { liveCardDeps, showLiveCard } from "./live-card";
import type { ChatPart } from "../../types";
import type { HarnessContext } from "../types";

function ctxWith(partTypes: string[] | null, tenantId = "roebel") {
  const parts: ChatPart[] = [];
  const ctx = { tenant: { id: tenantId }, turn: { partTypes }, emitPart: (p: ChatPart) => parts.push(p) } as unknown as HarnessContext;
  return { ctx, parts };
}

test("only offered to apps that render the card, and only for Röbel", () => {
  assert.equal(showLiveCard.available!(ctxWith(["schedule", "live_card"]).ctx), true);
  assert.equal(showLiveCard.available!(ctxWith(["schedule"]).ctx), false);
  assert.equal(showLiveCard.available!(ctxWith(null).ctx), false);
  assert.equal(showLiveCard.available!(ctxWith(["live_card"], "ags:13071000").ctx), false);
});

test("attaches the card and hands the data to the model", async () => {
  const original = liveCardDeps.data;
  liveCardDeps.data = async () => ({ termine: [] });
  try {
    const { ctx, parts } = ctxWith(["live_card"]);
    const out = (await showLiveCard.execute({ card: "waste" }, ctx)) as { daten: unknown };
    assert.deepEqual(parts, [{ type: "live_card", card: "waste" }]);
    assert.deepEqual(out.daten, { termine: [] });
  } finally {
    liveCardDeps.data = original;
  }
});
