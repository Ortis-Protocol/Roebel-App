// The agent's own look, changed by talking to it: "Zieh eine rote Regenjacke an", "Mach den Hintergrund blau".
//
//   change_my_look  new clothes, accessories, colours and/or tile colour (kie.ai edit of the current figure)
//   reset_my_look   back to the character's original artwork
//
// Only for the person's own agents with an illustrated character. Presets (Mecky) are shared by everyone, and an
// uploaded photo may show a real person, so neither is redrawn. The character stays (role, voice, name); its
// avatar gets imageUrl (tile) + figureUrl (transparent figure), see normalizeAvatar in ../../store.
//
// Rides on the 'images' pack and its daily limit. Risk 'private': only the person sees their agent.
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ToolInputError } from "../errors";
import type { GeneratedImagePart } from "../parts";
import type { HarnessContext, HarnessTool, ToolRegistry } from "../types";
import type { BotAvatarSpec } from "../../types";
import { AVATAR_UPLOAD_PREFIX } from "../../agent/avatar-image";
import { characterArt, characterById } from "../../agent/characters";
import type { AgentCharacter } from "../../agent/characters";
import { originalLook } from "../../agent/look";
import { LOOK_CARD, LookArtError, buildLookArt } from "../../agent/look-art";
import type { LookArt } from "../../agent/look-art";
import { IMAGE_BUCKET, ImageGenError, germanReason, imageCapMessage, imageCapState, imagesDeps, publishImagePart } from "./images";

/** Keeps the figure and cuts the background in one step (Nano Banana cannot output transparency). */
export const LOOK_MODEL = "gpt-image-2-6/sunburst-image-to-image";
/** 7.6 kie credits ≈ 0,038 $. */
export const LOOK_COST_MICROS = 38_000;
const LOOK_BUDGET_MS = 110_000;
const SITE_ORIGIN = "https://www.roebel.app";

const PRESET_TEXT =
  "Dieser Agent ist für alle da und behält sein Aussehen. Schlag vor, unter „Meine Agenten“ eine eigene Figur hinzuzufügen, die sich umstylen lässt.";
const NO_CHARACTER_TEXT =
  "Umstylen geht nur bei Agenten mit einer Figur, nicht mit eigenem Bild. Schlag vor, auf der Seite des Agenten eine Figur zu wählen.";

export function buildLookPrompt(change: string): string {
  return [
    `Edit this illustrated character. Requested change to its look: ${change.trim().replace(/\s+/g, " ")}`,
    "Change only clothing, accessories, props or colours as requested and leave everything else as it is. " +
    "Keep the same character: identical species, face, body proportions, pose, line work, shading and illustration style. " +
    "Friendly and suitable for children.",
    "Exactly one full-body figure, complete from head to feet, centred with margin. Fully transparent background, " +
    "no ground shadow, no text, no logos.",
  ].join("\n");
}

export function buildLookPayload(prompt: string, figureUrl: string): Record<string, unknown> {
  return {
    model: LOOK_MODEL,
    input: {
      prompt, input_urls: [figureUrl], aspect_ratio: "3:4", resolution: "1K", quality: "medium",
      background: "transparent", output_format: "png",
    },
  };
}

export interface LookAgent { isPreset: boolean; ownerWallet: string | null; avatar: BotAvatarSpec }

/** The character whose look may change, or a model-facing reason why not. */
export function restylable(agent: LookAgent | null, wallet: string): AgentCharacter {
  if (!agent || agent.isPreset || agent.ownerWallet !== wallet) throw new ToolInputError(PRESET_TEXT);
  const character = characterById(agent.avatar.character);
  if (!character) throw new ToolInputError(NO_CHARACTER_TEXT);
  return character;
}

// ---- I/O seams (stubbed in tests) --------------------------------------------------------

export const lookDeps = {
  async agent(botId: string): Promise<LookAgent | null> {
    const store = await import("../../store");
    const row = await store.getBotRow(botId);
    return row && { isPreset: row.is_preset, ownerWallet: row.owner_wallet, avatar: store.normalizeAvatar(row.avatar) };
  },
  async saveAvatar(wallet: string, botId: string, avatar: BotAvatarSpec): Promise<void> {
    const store = await import("../../store");
    if (!(await store.updateBot(wallet, botId, { avatar }))) throw new Error("[look] agent is gone");
  },
  /** kie.ai edit → bytes of a transparent PNG. */
  async generate(prompt: string, figureUrl: string): Promise<Uint8Array> {
    const { runKieImageTask, fetchGeneratedImage, KieImageError } = await import("../../../images/kie");
    try {
      const url = await runKieImageTask(buildLookPayload(prompt, figureUrl), LOOK_BUDGET_MS);
      return (await fetchGeneratedImage(url)).bytes;
    } catch (err) {
      if (err instanceof KieImageError) throw new ImageGenError(err.message);
      throw err;
    }
  },
  async fetchFigure(url: string): Promise<Uint8Array> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`[look] figure ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  },
  build: buildLookArt,
  /** Stores tile and figure under random names, like an uploaded avatar. */
  async storeAvatar(art: LookArt): Promise<{ imageUrl: string; figureUrl: string }> {
    const { createAdminClient } = await import("../../../supabase/admin");
    const bucket = createAdminClient().storage.from(IMAGE_BUCKET);
    const put = async (bytes: Uint8Array, ext: "jpg" | "png", contentType: string) => {
      const path = `${AVATAR_UPLOAD_PREFIX}/${randomUUID()}.${ext}`;
      const up = await bucket.upload(path, Buffer.from(bytes), { contentType, upsert: false, cacheControl: "31536000" });
      if (up.error) throw new Error(`[look] upload: ${up.error.message}`);
      return bucket.getPublicUrl(path).data.publicUrl;
    };
    const [imageUrl, figureUrl] = await Promise.all([put(art.tile, "jpg", "image/jpeg"), put(art.figure, "png", "image/png")]);
    return { imageUrl, figureUrl };
  },
};

// ---- change_my_look ------------------------------------------------------------------------

const changeInput = z.object({
  change: z.string().min(3).max(600).optional()
    .describe("Was sich ändern soll, konkret: Kleidung, Accessoires, Farben (z. B. „rote Regenjacke und gestreifter Schal“). Weglassen, wenn nur die Hintergrundfarbe wechselt."),
  backgroundColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()
    .describe("Hintergrundfarbe des Avatars als Hex-Wert; helle, gedeckte Töne passen am besten (z. B. #C9D9E8)."),
  fromOriginal: z.boolean().optional()
    .describe("true = vom Original der Figur ausgehen statt vom jetzigen Look (wenn der Mensch neu anfangen will)."),
}).refine((v) => Boolean(v.change || v.backgroundColor), { message: "change oder backgroundColor angeben" });
type ChangeInput = z.infer<typeof changeInput>;

/** One look at a time per agent (parallel calls would overwrite each other). */
const busy = new Set<string>();

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const notInRoutine = (ctx: HarnessContext) => !ctx.turn?.routineRun;

export const changeMyLook: HarnessTool<ChangeInput> = {
  name: "change_my_look",
  pack: "images",
  risk: "private",
  description:
    "Ändert DEIN eigenes Aussehen als Agent: Kleidung, Accessoires, Farben oder die Hintergrundfarbe deines Avatars. " +
    "Nutze das, sobald der Mensch dich umstylen will („zieh … an“, „setz eine Mütze auf“, „andere Farbe“), nicht generate_image. " +
    "Der neue Look gilt sofort überall und zählt als ein Bild im Tageslimit (nur Hintergrundfarbe: kostenlos). " +
    "Keine anzüglichen, hasserfüllten oder gewaltverherrlichenden Looks, keine Markenlogos.",
  inputSchema: changeInput,
  available: notInRoutine,
  summarize: ({ change }) => (change ? `Aussehen ändern: „${clip(change, 70)}“` : "Hintergrundfarbe ändern"),
  execute: async (input, ctx) => {
    const agent = await lookDeps.agent(ctx.botId);
    const character = restylable(agent, ctx.wallet);
    const before = agent!.avatar;
    if (busy.has(ctx.botId)) throw new ToolInputError("Dein Look wird gerade schon geändert. Warte, bis er fertig ist.");

    let remaining: number | null = null;
    if (input.change) {
      const [tier, used] = await Promise.all([imagesDeps.tier(ctx.wallet), imagesDeps.imagesToday(ctx.wallet)]);
      const cap = imageCapState(used, tier);
      if (cap.exceeded) throw new ToolInputError(imageCapMessage(tier, cap.limit));
      remaining = cap.remaining - 1;
    }

    const base = (input.fromOriginal ? null : before.figureUrl) ?? `${SITE_ORIGIN}${characterArt(character.id).full}`;
    const color = input.backgroundColor ?? (input.fromOriginal ? character.color : before.color);
    const card: GeneratedImagePart = {
      type: "generated_image", imageId: randomUUID(), status: "generating",
      prompt: clip(input.change ?? "Neue Hintergrundfarbe", 300), ...LOOK_CARD,
    };
    busy.add(ctx.botId);
    publishImagePart(ctx, card);
    let paid = false;
    try {
      const source = input.change
        ? await lookDeps.generate(buildLookPrompt(input.change), base)
        : await lookDeps.fetchFigure(base);
      paid = Boolean(input.change);
      const art = await lookDeps.build(source, color, { bustShare: character.bustShare, generator: `Röbel App / kie.ai ${LOOK_MODEL}` });
      const [urls, shown] = await Promise.all([
        lookDeps.storeAvatar(art),
        imagesDeps.store(ctx.threadId, { bytes: art.card, contentType: "image/jpeg" }),
      ]);
      // The job took a while: take name/personality edits made meanwhile, and stop if the figure was swapped.
      const now = await lookDeps.agent(ctx.botId);
      if (restylable(now, ctx.wallet).id !== character.id) throw new ImageGenError("Die Figur wurde inzwischen gewechselt.");
      await lookDeps.saveAvatar(ctx.wallet, ctx.botId, { ...now!.avatar, ...urls, color });
      publishImagePart(ctx, { ...card, status: "done", url: shown.url });
      return {
        ok: true, ...(remaining === null ? {} : { remainingToday: Math.max(0, remaining) }),
        note: "Dein neuer Look ist aktiv und wird im Chat gezeigt. Reagiere in einem kurzen Satz darauf, ohne Link. " +
          "Weitere Wünsche: change_my_look noch einmal; zurück zum Original: reset_my_look.",
      };
    } catch (err) {
      console.error("[look] change_my_look failed", err);
      const reason = err instanceof LookArtError ? "Der neue Look ist nicht sauber gelungen." : germanReason(err);
      publishImagePart(ctx, { ...card, status: "failed", error: reason });
      return { error: `${reason} Dein Aussehen ist unverändert. Sag das kurz und biete an, es mit anderen Worten zu versuchen.` };
    } finally {
      busy.delete(ctx.botId);
      // A finished job costs money even when its picture could not be used.
      if (input.change) {
        await imagesDeps.recordRun(ctx, paid, paid ? undefined : "look failed", LOOK_COST_MICROS)
          .catch((e) => console.error("[look] record run", e));
      }
    }
  },
};

// ---- reset_my_look -------------------------------------------------------------------------

export const resetMyLook: HarnessTool<Record<string, never>> = {
  name: "reset_my_look",
  pack: "images",
  risk: "private",
  description: "Setzt DEIN Aussehen als Agent auf das Original deiner Figur zurück (nach change_my_look).",
  inputSchema: z.object({}) as unknown as z.ZodType<Record<string, never>>,
  available: notInRoutine,
  summarize: () => "Aussehen zurücksetzen",
  execute: async (_input, ctx) => {
    const agent = await lookDeps.agent(ctx.botId);
    const character = restylable(agent, ctx.wallet);
    if (!agent!.avatar.figureUrl) return { ok: true, note: "Du trägst schon deinen Original-Look." };
    await lookDeps.saveAvatar(ctx.wallet, ctx.botId, originalLook(agent!.avatar, character));
    return { ok: true, note: "Du siehst wieder aus wie im Original. Bestätige das in einem kurzen Satz." };
  },
};

export function register(registry: ToolRegistry): void {
  registry.registerTool(changeMyLook);
  registry.registerTool(resetMyLook);
}
