import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveModel } from "./models";
import { SAIA_MODELS } from "../ai/saia";

const env = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;

test("SAIA_ROUTES=search uses SAIA for the Suche page only", () => {
  const on = env({ SAIA_API_KEY: "k", SAIA_ROUTES: "search" });
  assert.equal(resolveModel("bot-smart", { env: on, surface: "search" }).provider, "saia");
  assert.equal(resolveModel("bot-smart", { env: on }).provider, "anthropic");
  assert.equal(resolveModel("bot-smart", { env: env({}), surface: "search" }).provider, "anthropic");
});

test("the Suche page gets the fast SAIA model whatever the bot's route", () => {
  const on = env({ SAIA_API_KEY: "k", SAIA_ROUTES: "search,bot-smart" });
  assert.equal(resolveModel("bot-smart", { env: on, surface: "search" }).modelId, SAIA_MODELS.search);
  assert.equal(resolveModel("bot-smart", { env: on }).modelId, SAIA_MODELS["bot-smart"]);
});
