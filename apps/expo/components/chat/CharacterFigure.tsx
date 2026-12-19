import React, { useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { imageFade } from '@/lib/image-fade';
import type { BotAvatarSpec } from '@/lib/chat/types';
import { MECKY_COLOR, characterArt, characterById } from '@/lib/chat/characters';
import { MECKY_AVATAR_SPEC, MECKY_TILE_URL, botPictureUrl } from '@/lib/chat/avatar-picture';
import { BotAvatar } from './BotAvatar';
import { useChatTokens } from './tokens';

export type CharacterFigureProps = {
  /** Character id; null or unknown shows `fallback` (the agent's picture) as a large round avatar. */
  characterId: string | null | undefined;
  /** Height of the stage; the figure is fitted inside. */
  height: number;
  /**
   * The agent's avatar: shown when there is no character (own picture, Mecky, or initial tile; defaults to
   * Mecky), and the source of a look made in the chat (figureUrl + color).
   */
  fallback?: BotAvatarSpec;
  /** Agent name, for Mecky's picture and the letter of the initial tile. */
  name?: string;
  /** Rounded stage in the character's colour (default); false draws the figure only. */
  stage?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** The transparent full figure of a character on its colour, else the agent's picture. Remote, cached on disk. */
export function CharacterFigure({ characterId, height, fallback, name, stage = true, style }: CharacterFigureProps) {
  const t = useChatTokens();
  const character = characterById(characterId);
  const [failed, setFailed] = useState<string[]>([]);
  // A look made in the chat replaces the original figure; if it fails to load, the original is shown.
  const look = character && fallback?.character === character.id && fallback?.figureUrl ? fallback : null;
  const candidates = character ? [look?.figureUrl, characterArt(character.id).full] : [];
  const figureUrl = candidates.find((u) => !!u && !failed.includes(u)) ?? null;
  const spec = fallback ?? MECKY_AVATAR_SPEC;
  // Characters stand on their colour, Mecky on his; own pictures on the neutral chip grey.
  const color = look?.color ?? character?.color ?? (botPictureUrl(spec, name) === MECKY_TILE_URL ? MECKY_COLOR : t.chipBackground);
  return (
    <View
      style={[
        styles.stage,
        figureUrl ? styles.bottom : styles.middle,
        { height },
        stage ? { backgroundColor: color, borderRadius: 28 } : null,
        style,
      ]}
    >
      {figureUrl ? (
        <Image
          source={{ uri: figureUrl }}
          style={{ width: '100%', height: Math.max(0, height - (stage ? 16 : 0)) }}
          contentFit="contain"
          contentPosition="bottom"
          cachePolicy="memory-disk"
          recyclingKey={figureUrl}
          transition={imageFade(150)}
          accessible={false}
          onError={() => setFailed((f) => [...f, figureUrl])}
        />
      ) : (
        <BotAvatar spec={spec} name={name} size={Math.round(Math.min(160, height * 0.6))} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { alignItems: 'center', overflow: 'hidden' },
  bottom: { justifyContent: 'flex-end' },
  middle: { justifyContent: 'center' },
});

export default CharacterFigure;
