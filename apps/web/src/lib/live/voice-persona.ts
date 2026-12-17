// Who the voice agent is on a call: the chat agent the person tapped "Anrufen" on.
// Sent as LiveKit agent dispatch metadata; the worker (agents/mecky-voice/agent.ts) reads it and keeps
// its own allowlist of voices, so a bad value here only falls back to Mecky's voice.
import { normalizeAvatar, type BotRow } from "@/lib/chat/store";
import { agentOverlay } from "@/lib/chat/agent/profile";
import { characterById } from "@/lib/chat/agent/characters";

/** OpenAI realtime voices (LiveKit Inference, openai/gpt-realtime-*). MUST MATCH the worker's VOICES. */
export const VOICES = ["marin", "cedar", "alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse"] as const;
export type Voice = (typeof VOICES)[number];

/** One voice per illustrated character; feminine characters get the lighter voices. */
const CHARACTER_VOICES: Record<string, Voice> = {
  wolke: "sage",
  pilzi: "coral",
  lumi: "shimmer",
  lilo: "alloy",
  ida: "marin",
  stine: "sage",
  mari: "coral",
  fritz: "ballad",
  eiko: "echo",
  olli: "verse",
  otto: "ash",
  klaas: "cedar",
  einar: "echo",
};

/** Presets without a character, by slug. Mecky keeps the voice it always had. */
const PRESET_VOICES: Record<string, Voice> = {
  mecky: "marin",
  tagesplaner: "sage",
  recherche: "ash",
};

/** Same agent → same voice on every call, also for own agents without a character. */
function stableVoice(id: string): Voice {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return VOICES[h % VOICES.length];
}

export function voiceForBot(bot: Pick<BotRow, "id" | "slug" | "avatar">): Voice {
  const character = characterById(normalizeAvatar(bot.avatar).character);
  if (character && CHARACTER_VOICES[character.id]) return CHARACTER_VOICES[character.id];
  if (bot.slug && PRESET_VOICES[bot.slug]) return PRESET_VOICES[bot.slug];
  return stableVoice(bot.id);
}

export interface VoicePersona {
  name: string;
  voice: Voice;
  /** The agent's own persona text (character, personality, the bot's instructions). */
  instructions: string;
}

const MAX_INSTRUCTIONS = 6000;

export async function voicePersona(wallet: string, bot: BotRow): Promise<VoicePersona> {
  const overlay = await agentOverlay(wallet, bot);
  const parts = [overlay.block, bot.instructions?.trim()].filter((p): p is string => Boolean(p));
  return {
    name: overlay.name,
    voice: voiceForBot(bot),
    instructions: parts.join("\n\n").slice(0, MAX_INSTRUCTIONS),
  };
}
