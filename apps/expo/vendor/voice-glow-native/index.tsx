'use no memo';
import React from 'react';
import { Canvas, Fill, Shader, Skia } from '@shopify/react-native-skia';
import { useFrameCallback, useReducedMotion, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { INITIAL_GLOW_STATE, glowUniforms, stepGlow, type GlowInput, type VoiceGlowMode } from './engine';
import { VOICE_GLOW_SKSL } from './shader';

const effect = Skia.RuntimeEffect.Make(VOICE_GLOW_SKSL);
if (!effect) throw new Error('voice-glow-native: the shader does not compile');
const source = effect;

export type VoiceGlowProps = {
  mode: VoiceGlowMode;
  /** 0–1 loudness, read every frame. */
  level: SharedValue<number>;
  width: number;
  height: number;
  dark: boolean;
};

/** Colourful light rising from the bottom edge with the voice. Unmount it once it has faded out. */
export function VoiceGlow({ mode, level, width, height, dark }: VoiceGlowProps) {
  const reducedMotion = useReducedMotion();
  const first: GlowInput = { dt: 0, level: 0, mode, width, height, dark, reducedMotion };
  const state = useSharedValue(INITIAL_GLOW_STATE);
  const uniforms = useSharedValue(glowUniforms(INITIAL_GLOW_STATE, first));

  useFrameCallback((frame) => {
    'worklet';
    const input: GlowInput = {
      dt: (frame.timeSincePreviousFrame ?? 16) / 1000,
      level: level.value,
      mode,
      width,
      height,
      dark,
      reducedMotion,
    };
    const next = stepGlow(state.value, input);
    state.value = next;
    uniforms.value = glowUniforms(next, input);
  });

  return (
    <Canvas style={{ width, height }}>
      <Fill>
        <Shader source={source} uniforms={uniforms} />
      </Fill>
    </Canvas>
  );
}
