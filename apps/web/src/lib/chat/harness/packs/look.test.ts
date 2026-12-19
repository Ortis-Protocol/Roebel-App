import { test } from "node:test";
import assert from "node:assert/strict";
import { isToolInputError } from "../errors";
import type { HarnessContext } from "../types";
import type { BotAvatarSpec, ChatPart } from "../../types";
import { AGENT_CHARACTERS, characterById } from "../../agent/characters";
import { LookArtError, bustBox, hasClearCorners } from "../../agent/look-art";
import { imagesDeps } from "./images";
import { LOOK_COST_MICROS, buildLookPayload, buildLookPrompt, changeMyLook, lookDeps, resetMyLook, type LookAgent } from "./look";

const WALLET = "0x" + "11".repeat(20);
const AVATAR: BotAvatarSpec = { shape: "circle", color: "#F7CFB4", eyes: "dots", character: "mia", personality: "direkt" };
const LOOK = { imageUrl: "https://x.supabase.co/tile.jpg", figureUrl: "https://x.supabase.co/figure.png" };

const inputError = (re: RegExp) => (err: unknown) => {
  assert.ok(isToolInputError(err), String(err));
  assert.match((err as Error).message, re);
  return true;
};

function setup(over: { agent?: Partial<LookAgent> | null; deps?: Partial<typeof lookDeps>; used?: number } = {}) {
  const oldLook = { ...lookDeps };
  const oldImages = { ...imagesDeps };
  const agent: LookAgent | null = over.agent === null ? null : { isPreset: false, ownerWallet: WALLET, avatar: AVATAR, ...over.agent };
  const log = { saved: [] as BotAvatarSpec[], refs: [] as string[], colors: [] as string[], runs: [] as [boolean, number | undefined][] };
  const parts: ChatPart[] = [];
  Object.assign(lookDeps, {
    agent: async () => agent,
    saveAvatar: async (_w: string, _b: string, a: BotAvatarSpec) => { log.saved.push(a); },
    generate: async (_p: string, url: string) => { log.refs.push(url); return new Uint8Array([1]); },
    fetchFigure: async (url: string) => { log.refs.push(url); return new Uint8Array([1]); },
    build: async (_s: Uint8Array, color: string) => { log.colors.push(color); return { tile: new Uint8Array(), figure: new Uint8Array(), card: new Uint8Array() }; },
    storeAvatar: async () => LOOK,
    ...over.deps,
  });
  Object.assign(imagesDeps, {
    tier: async () => "free", imagesToday: async () => over.used ?? 0,
    store: async () => ({ url: "https://x.supabase.co/card.jpg" }),
    recordRun: async (_c: HarnessContext, ok: boolean, _e?: string, cost?: number) => { log.runs.push([ok, cost]); },
  });
  const ctx = { wallet: WALLET, threadId: "t", botId: "b", taskId: null, profile: null, emitPart: () => {}, turn: { updatePart: (p: ChatPart) => parts.push(p) } } as unknown as HarnessContext;
  return { ctx, log, parts, restore: () => { Object.assign(lookDeps, oldLook); Object.assign(imagesDeps, oldImages); } };
}

test("change_my_look edits the original figure, saves tile + figure and keeps character and personality", async () => {
  const s = setup();
  try {
    const out = (await changeMyLook.execute({ change: "rote Regenjacke" }, s.ctx)) as { ok: boolean; remainingToday: number };
    assert.equal(out.ok, true);
    assert.equal(out.remainingToday, 4);
    assert.deepEqual(s.log.refs, ["https://www.roebel.app/agents/mia/full.webp"]);
    assert.deepEqual(s.log.saved, [{ ...AVATAR, ...LOOK }]);
    assert.deepEqual(s.log.runs, [[true, LOOK_COST_MICROS]]);
    assert.deepEqual(s.parts.map((p) => (p as { status: string }).status), ["generating", "done"]);
  } finally { s.restore(); }
});

test("the next change builds on the current look, fromOriginal starts over", async () => {
  const s = setup({ agent: { avatar: { ...AVATAR, ...LOOK, color: "#112233" } } });
  try {
    await changeMyLook.execute({ change: "dazu ein Schal" }, s.ctx);
    await changeMyLook.execute({ change: "Matrosenanzug", fromOriginal: true }, s.ctx);
    assert.deepEqual(s.log.refs, [LOOK.figureUrl, "https://www.roebel.app/agents/mia/full.webp"]);
    assert.deepEqual(s.log.colors, ["#112233", characterById("mia")!.color]);
  } finally { s.restore(); }
});

test("a new background colour needs no generation and no quota", async () => {
  const s = setup({ used: 5, deps: { generate: async () => { throw new Error("must not generate"); } } });
  try {
    const out = (await changeMyLook.execute({ backgroundColor: "#C9D9E8" }, s.ctx)) as { ok: boolean };
    assert.equal(out.ok, true);
    assert.equal(s.log.saved[0].color, "#C9D9E8");
    assert.deepEqual(s.log.runs, []);
  } finally { s.restore(); }
});

test("presets, foreign agents and own pictures are not restyled; the daily limit holds", async () => {
  const { personality, ...plain } = AVATAR;
  const cases: [Parameters<typeof setup>[0], RegExp][] = [
    [{ agent: { isPreset: true, ownerWallet: null } }, /für alle da/],
    [{ agent: { ownerWallet: "0xother" } }, /für alle da/],
    [{ agent: { avatar: { ...plain, character: undefined, imageUrl: LOOK.imageUrl } } }, /eigenem Bild/],
    [{ used: 5 }, /Tageslimit/],
  ];
  for (const [over, re] of cases) {
    const s = setup(over);
    try {
      await assert.rejects(changeMyLook.execute({ change: "Hut" }, s.ctx), inputError(re));
      assert.equal(s.parts.length, 0);
      assert.equal(s.log.saved.length, 0);
    } finally { s.restore(); }
  }
});

test("an unusable result leaves the look alone but is still counted", async () => {
  const s = setup({ deps: { build: async () => { throw new LookArtError("background"); } } });
  try {
    const out = (await changeMyLook.execute({ change: "Hut" }, s.ctx)) as { error: string };
    assert.match(out.error, /unverändert/);
    assert.equal(s.log.saved.length, 0);
    assert.deepEqual(s.log.runs, [[true, LOOK_COST_MICROS]]);
    assert.equal((s.parts.at(-1) as { status: string }).status, "failed");
  } finally { s.restore(); }
});

test("reset_my_look brings back the character's artwork and colour", async () => {
  const s = setup({ agent: { avatar: { ...AVATAR, ...LOOK, color: "#112233" } } });
  try {
    await resetMyLook.execute({}, s.ctx);
    assert.deepEqual(s.log.saved, [AVATAR]);
  } finally { s.restore(); }
});

test("input needs a change or a colour; prompt and payload keep the character and transparency", () => {
  assert.equal(changeMyLook.inputSchema.safeParse({}).success, false);
  assert.equal(changeMyLook.inputSchema.safeParse({ backgroundColor: "blau" }).success, false);
  assert.match(buildLookPrompt("gelber Mantel"), /gelber Mantel[\s\S]*Keep the same character/);
  assert.equal((buildLookPayload("p", "u").input as { background: string }).background, "transparent");
});

test("bustBox centres on the head, not on a tail below it; tall ears get a taller crop", () => {
  const w = 100, h = 200;
  const alpha = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((x >= 10 && x < 50) || (y > 100 && x >= 50)) alpha[y * w + x] = 255;
  const box = bustBox(alpha, w, h);
  assert.equal(Math.round(box.left + box.side / 2), 30);
  assert.ok(bustBox(alpha, w, h, 0.62).side > box.side);
  assert.equal(hasClearCorners(alpha, w, h), false);
});

test("character ids and colours are well formed and unique", () => {
  assert.equal(new Set(AGENT_CHARACTERS.map((c) => c.id)).size, AGENT_CHARACTERS.length);
  assert.equal(new Set(AGENT_CHARACTERS.map((c) => c.role)).size, AGENT_CHARACTERS.length);
  for (const c of AGENT_CHARACTERS) assert.match(c.color, /^#[0-9A-F]{6}$/);
});
