import React, { useEffect, useRef, useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/context/ThemeContext';
import { skiaAvailable } from '@/lib/card-design/skia-available';
import type { DistortionWaveHandle, DistortionWaveProps } from '@/vendor/distortion-waves';

/** A rectangle in the wrapped view's own points. */
export type WaveSource = { x: number; y: number; w: number; h: number };

type WaveComponent = React.ForwardRefExoticComponent<DistortionWaveProps & React.RefAttributes<DistortionWaveHandle>>;

/** The wave is tuned for a phone screen; a chat card is smaller. */
const CARD_SCALE = 0.7;

let cached: WaveComponent | null | undefined;

/**
 * Loaded on first use: the library compiles its shader on import and throws when that fails.
 * A device without it shows the card without a wave.
 */
function loadWave(): WaveComponent | null {
  if (cached !== undefined) return cached;
  // A binary without Skia (store builds before 3.10.0) must never import it.
  if (!skiaAvailable()) return (cached = null);
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cached = (require('@/vendor/distortion-waves') as { DistortionWave: WaveComponent }).DistortionWave;
  } catch (err) {
    console.warn('[SubmissionWave] wave unavailable', err);
    cached = null;
  }
  return cached;
}

export type SubmissionWaveProps = {
  /** Turning true runs the wave once over the children (a submission went through). */
  play: boolean;
  /** Where the wave leaves from, usually the button that sent the submission. */
  source?: WaveSource | null;
  /** Size of the wave: 1 for a whole page. */
  scale?: number;
  /** Carries the size and the corner radius of the wrapped card. */
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
};

/**
 * Distortion wave (libraries.dev/waves) over a submission: it leaves from the button and passes
 * over the card as the submission goes through. Reduced motion is handled by the library.
 */
export function SubmissionWave({ play, source, scale = CARD_SCALE, style, children }: SubmissionWaveProps) {
  const { isDark } = useTheme();
  const [Wave] = useState(loadWave);
  const ref = useRef<DistortionWaveHandle>(null);
  const played = useRef(play);

  useEffect(() => {
    if (!play || played.current) return;
    played.current = true;
    const s = source;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    try {
      ref.current?.play(
        s ? { source: { x: s.x / scale, y: s.y / scale, w: s.w / scale, h: s.h / scale } } : undefined,
      );
    } catch (err) {
      console.warn('[SubmissionWave] play failed', err);
    }
  }, [play, source, scale]);

  if (!Wave) return <View style={style}>{children}</View>;
  return (
    <Wave ref={ref} style={style} scale={scale} prewarm={false} appearance={isDark ? 'dark' : 'light'}>
      {children}
    </Wave>
  );
}

export default SubmissionWave;
