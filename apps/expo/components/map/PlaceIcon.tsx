/**
 * The illustrated icon of a place category, the same picture as on its pin.
 * An emoji without a picture is drawn as text.
 */
import React from 'react';
import { Text, View } from 'react-native';
import { Image } from 'expo-image';

import { EMOJI_IMAGE_POINTS } from '@/lib/map/markers';
import { useMarkerArt } from '@/lib/map/marker-art';

type Props = {
  emoji: string;
  size: number;
};

export default function PlaceIcon({ emoji, size }: Props) {
  const art = useMarkerArt();
  const box = { width: size, height: size };
  if (!art.ready) return <View style={box} />;
  const uri = size > EMOJI_IMAGE_POINTS ? art.large(emoji) : art.pin(emoji);
  if (!uri) return <Text style={{ fontSize: size * 0.75 }}>{emoji}</Text>;
  // Decorative: the category name always stands next to it or on the row.
  return (
    <Image
      source={{ uri }}
      style={box}
      contentFit="contain"
      cachePolicy="memory-disk"
      recyclingKey={uri}
      accessible={false}
    />
  );
}
