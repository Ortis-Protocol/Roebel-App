import React, { useEffect, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import type { AudioRecorder } from 'expo-audio';
import { useTheme } from '@/context/ThemeContext';
import { skiaAvailable } from '@/lib/card-design/skia-available';
import { voiceLevel } from '@/lib/chat/voice-level';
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

const LEVEL_INTERVAL_MS = 60;
/** The glow fades out in 0.5 s. */
const FADE_OUT_MS = 600;

export type VoiceGlowProps = {
  recorder: AudioRecorder;
  recording: boolean;
  /** The recording is being turned into text: the light sweeps from side to side. */
  transcribing: boolean;
  /** Distance of the glow's edge from the bottom of the screen. */
  bottom: number;
};

/**
 * Voice input (libraries.dev/voice): light rises from the bottom of the page as loud as the person
 * speaks. Lies behind the composer and takes no touches.
 */
export function VoiceGlow(props: VoiceGlowProps) {
  const active = props.recording || props.transcribing;
  const [mounted, setMounted] = useState(active);
  if (active && !mounted) setMounted(true);
  useEffect(() => {
    if (active) return;
    const timer = setTimeout(() => setMounted(false), FADE_OUT_MS);
    return () => clearTimeout(timer);
  }, [active]);
  return mounted ? <LoadedGlow {...props} /> : null;
}

function LoadedGlow({ recorder, recording, transcribing, bottom }: VoiceGlowProps) {
  const [Glow] = useState(loadGlow);
  const { variant } = useTheme();
  const window = useWindowDimensions();
  const level = useSharedValue(0);

  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => {
      try {
        level.set(voiceLevel(recorder.getStatus().metering));
      } catch {
        // The recorder is being released.
      }
    }, LEVEL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [recorder, recording, level]);

  if (!Glow) return null;
  return (
    <View pointerEvents="none" style={[styles.glow, { bottom }]}>
      <Glow
        mode={recording ? 'listening' : transcribing ? 'thinking' : null}
        level={level}
        width={window.width}
        height={Math.round(Math.min(440, window.height * 0.5))}
        dark={variant !== 'light'}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  glow: { position: 'absolute', left: 0, right: 0 },
});

export default VoiceGlow;
