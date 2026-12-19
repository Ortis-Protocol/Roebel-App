import { test } from "node:test";
import assert from "node:assert/strict";
import { matchStarter, starterById } from "./starters";
import { buildSystemPrompt, nowLine } from "./prompts";
import { effortFor } from "./runtime";
import { eventIdFrom } from "./harness/actions";

test("the shortcut prompts have a fixed answer", () => {
  assert.equal(matchStarter("Ich möchte ein Event einreichen. Frag mich nach allem, was du dafür brauchst. ", null)?.id, "event");
  assert.equal(matchStarter("Ich möchte ein Event einreichen.", null), null);
  assert.equal(starterById("event")?.id, "event");
  assert.equal(starterById("nope"), null);
});

test("cards only go to clients that can show them", () => {
  assert.equal(matchStarter("Wann wird der Müll abgeholt?", ["schedule"]), null);
  assert.equal(matchStarter("Wann wird der Müll abgeholt?", ["live_card"])?.id, "waste");
});

test("without a date the prompt is the same every minute", () => {
  const ctx = { botName: "Mecky", instructions: "", otherBots: [], files: [], canSearch: false };
  assert.ok(!buildSystemPrompt(ctx).includes("Jetzt ist"));
  assert.ok(buildSystemPrompt({ ...ctx, now: new Date() }).includes(nowLine(new Date()).slice(0, 12)));
});

test("Haiku never gets the effort option", () => {
  assert.equal(effortFor("bot-fast", "search"), null);
  assert.equal(effortFor("bot-smart", "search"), "low");
});

test("an executed submission hands the event id to the app", () => {
  assert.equal(eventIdFrom({ ok: true, eventId: "d1450995-0000-4000-8000-000000000000" }), "d1450995-0000-4000-8000-000000000000");
  assert.equal(eventIdFrom({ ok: true, eventId: "x" }), undefined);
  assert.equal(eventIdFrom(null), undefined);
});
