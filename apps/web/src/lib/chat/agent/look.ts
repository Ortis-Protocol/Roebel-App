// A restyled agent keeps its character; only the artwork on its avatar is its own (imageUrl + figureUrl).
import type { BotAvatarSpec } from "../types";
import type { AgentCharacter } from "./characters";

/** The avatar with the character's own artwork and colour again. */
export function originalLook(avatar: BotAvatarSpec, character: AgentCharacter): BotAvatarSpec {
  const { imageUrl: _tile, figureUrl: _figure, ...rest } = avatar;
  return { ...rest, color: character.color };
}
