/**
 * The illustrated icon of a place category, the same picture as on its pin.
 * An emoji without a picture is drawn as text.
 */
import React from 'react';
import { Text } from 'react-native';
import { Image } from 'expo-image';

import { EMOJI_IMAGE_POINTS } from '@/lib/map/markers';
import { markerArt, markerArtLarge } from '@/lib/map/marker-art';

type Props = {
  emoji: string;
  size: number;
};

export default function PlaceIcon({ emoji, size }: Props) {
  const art = size > EMOJI_IMAGE_POINTS ? markerArtLarge(emoji) : markerArt(emoji);
  if (!art) return <Text style={{ fontSize: size * 0.75 }}>{emoji}</Text>;
  // Decorative: the category name always stands next to it or on the row.
  return <Image source={art} style={{ width: size, height: size }} contentFit="contain" accessible={false} />;
}
