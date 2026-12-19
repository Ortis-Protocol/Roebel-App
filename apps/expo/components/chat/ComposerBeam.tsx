import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '@/context/ThemeContext';
import { skiaAvailable } from '@/lib/card-design/skia-available';
import type { BorderBeamProps } from '@/vendor/border-beam-native';

type BeamComponent = React.ComponentType<BorderBeamProps>;

let cached: BeamComponent | null | undefined;

/**
 * Loaded on first use: the library compiles its shaders on import and throws when that fails.
 * A device without them shows the composer without a beam.
 */
function loadBeam(): BeamComponent | null {
  if (cached !== undefined) return cached;
  // A binary without Skia (store builds before 3.10.0) must never import it.
  if (!skiaAvailable()) return (cached = null);
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cached = (require('@/vendor/border-beam-native') as { BorderBeam: BeamComponent }).BorderBeam;
  } catch (err) {
    console.warn('[ComposerBeam] beam unavailable', err);
    cached = null;
  }
  return cached;
}

export type ComposerBeamProps = {
  /** The assistant is working on a reply. */
  active: boolean;
  /** Corner radius of the pill the beam follows. */
  radius: number;
};

/** Light running round the composer pill (libraries.dev/beam). Lies over the pill, takes no touches. */
export function ComposerBeam({ active, radius }: ComposerBeamProps) {
  // Nothing is loaded (and no shader compiled) until the beam is first needed.
  const [used, setUsed] = useState(active);
  if (active && !used) setUsed(true);
  return used ? <LoadedBeam active={active} radius={radius} /> : null;
}

function LoadedBeam({ active, radius }: ComposerBeamProps) {
  const [Beam] = useState(loadBeam);
  const { variant } = useTheme();
  if (!Beam) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Beam
        style={StyleSheet.absoluteFill}
        size="md"
        active={active}
        borderRadius={radius}
        theme={variant === 'light' ? 'light' : 'dark'}
      >
        <View style={StyleSheet.absoluteFill} />
      </Beam>
    </View>
  );
}

export default ComposerBeam;
