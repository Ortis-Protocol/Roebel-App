import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { fontFamily } from '@/constants/theme';

/** Painted textures in the app's illustration palette, one picked per person. */
const TEXTURES = [
  require('@/assets/illustration/avatar/sky.webp'),
  require('@/assets/illustration/avatar/periwinkle.webp'),
  require('@/assets/illustration/avatar/gold.webp'),
  require('@/assets/illustration/avatar/cream.webp'),
  require('@/assets/illustration/avatar/sage.webp'),
];

/** Stable pick: the same seed (wallet, id or name) always gets the same texture. */
function textureFor(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return TEXTURES[Math.abs(h) % TEXTURES.length];
}

/**
 * Avatar for someone without a photo: a textured painted circle with their
 * initial in navy (the texture is light in both themes, so the ink stays navy).
 */
export function AvatarFallback({ size, initial, seed }: { size: number; initial?: string; seed?: string }) {
  const letter = (initial ?? '').trim().charAt(0).toUpperCase();
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Image
        source={textureFor(seed || letter || '?')}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        accessible={false}
        accessibilityIgnoresInvertColors
      />
      {letter ? (
        <Text style={[styles.initial, { fontSize: size * 0.42 }]} allowFontScaling={false}>
          {letter}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  initial: { fontFamily: fontFamily.heading, color: '#0B2E55' },
});

export default AvatarFallback;
