import { useContentDimensions } from '@/lib/layout/useLayoutClass';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { skiaAvailable } from '@/lib/card-design/skia-available';
import type { VoiceGlowProps as GlowProps } from '@/vendor/voice-glow-native';

type GlowComponent = React.ComponentType<GlowProps>;

let cached: GlowComponent | null | undefined;

/** Loaded on first use. A binary without Skia, or a device without the shader, shows no glow. */
function loadGlow(): GlowComponent | null {
  if (cached !== undefined) return cached;
  if (!skiaAvailable()) return (cached = null);
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cached = (require('@/vendor/voice-glow-native') as { VoiceGlow: GlowComponent }).VoiceGlow;
  } catch (err) {
    console.warn('[VoiceGlow] glow unavailable', err);
    cached = null;
  }
  return cached;
}

export type VoiceGlowProps = Omit<GlowProps, 'width' | 'height'>;

/** Light rising from the bottom edge as loud as the person speaks (libraries.dev/voice). Takes no touches. */
export function VoiceGlow(props: VoiceGlowProps) {
  const [Glow] = useState(loadGlow);
  const window = useContentDimensions();
  if (!Glow) return null;
  return (
    <View pointerEvents="none" style={styles.glow}>
      <Glow {...props} width={window.width} height={Math.round(Math.min(480, window.height * 0.55))} />
    </View>
  );
}

const styles = StyleSheet.create({
  glow: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});

export default VoiceGlow;
