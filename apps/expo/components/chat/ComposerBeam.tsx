import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAudioRecorderState, type AudioRecorder } from 'expo-audio';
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

/** Quietest and loudest level the glow answers to, dB. */
const QUIET_DB = -55;
const LOUD_DB = -10;

/** 0–1 strength of the glow for a recorder level in dB; a steady glow without a level. */
export function voiceStrength(db: number | undefined | null): number {
  if (typeof db !== 'number' || !isFinite(db)) return 0.8;
  const level = Math.min(Math.max((db - QUIET_DB) / (LOUD_DB - QUIET_DB), 0), 1);
  return 0.3 + 0.7 * level;
}

export type ComposerBeamMode = 'voice' | 'working' | null;

export type ComposerBeamProps = {
  /** voice: a glow along the bottom edge that follows the voice. working: a beam running round the pill. */
  mode: ComposerBeamMode;
  /** The recorder whose level drives the voice glow. */
  recorder?: AudioRecorder;
  /** Corner radius of the pill the beam follows. */
  radius: number;
};

function Beam({ Component, mode, strength, radius }: { Component: BeamComponent; mode: ComposerBeamMode; strength: number; radius: number }) {
  const { variant } = useTheme();
  // The last shown type stays while the beam fades out.
  const [shown, setShown] = useState<'voice' | 'working'>(mode ?? 'working');
  if (mode && mode !== shown) setShown(mode);
  return (
    <Component
      style={StyleSheet.absoluteFill}
      size={shown === 'voice' ? 'line' : 'md'}
      active={mode !== null}
      strength={strength}
      borderRadius={radius}
      theme={variant === 'light' ? 'light' : 'dark'}
    >
      <View style={StyleSheet.absoluteFill} />
    </Component>
  );
}

/** Reads the microphone level about ten times a second; only this small layer re-renders. */
function VoiceBeam({ Component, recorder, radius }: { Component: BeamComponent; recorder: AudioRecorder; radius: number }) {
  const status = useAudioRecorderState(recorder, 100);
  return <Beam Component={Component} mode="voice" strength={voiceStrength(status.metering)} radius={radius} />;
}

/**
 * Light on the composer pill (libraries.dev/beam). While a voice prompt is recorded it is the
 * line beam along the bottom edge, as strong as the voice is loud: the stand-in for
 * libraries.dev/voice, which has no React Native version yet and is this beam's sibling. While
 * the assistant works it is the beam running round the pill. Lies over the pill, takes no touches.
 */
export function ComposerBeam({ mode, recorder, radius }: ComposerBeamProps) {
  // Nothing is loaded (and no shader compiled) until the beam is first needed.
  const [used, setUsed] = useState(mode !== null);
  if (mode !== null && !used) setUsed(true);
  if (!used) return null;
  return <LoadedBeam mode={mode} recorder={recorder} radius={radius} />;
}

function LoadedBeam({ mode, recorder, radius }: ComposerBeamProps) {
  const [Component] = useState(loadBeam);
  if (!Component) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {mode === 'voice' && recorder ? (
        <VoiceBeam Component={Component} recorder={recorder} radius={radius} />
      ) : (
        <Beam Component={Component} mode={mode} strength={1} radius={radius} />
      )}
    </View>
  );
}

export default ComposerBeam;
