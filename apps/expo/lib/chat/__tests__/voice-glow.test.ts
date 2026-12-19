import { readFileSync } from 'fs';
import { join } from 'path';
import { voiceLevel } from '../voice-level';
import { INITIAL_GLOW_STATE, glowUniforms, stepGlow, type GlowInput, type VoiceGlowMode } from '@/vendor/voice-glow-native/engine';

const input = (mode: VoiceGlowMode, level = 0): GlowInput => ({
  dt: 1 / 60, level, mode, width: 412, height: 440, dark: false, reducedMotion: false,
});
const run = (from: typeof INITIAL_GLOW_STATE, i: GlowInput, frames: number) => {
  let s = from;
  for (let n = 0; n < frames; n++) s = stepGlow(s, i);
  return s;
};
const numbers = (v: unknown): number[] => (Array.isArray(v) ? v : [v]) as number[];

describe('voice glow', () => {
  it('maps the recorder level to 0–1', () => {
    expect(voiceLevel(undefined)).toBe(0.2);
    expect(voiceLevel(-160)).toBeCloseTo(0);
    expect(voiceLevel(-20)).toBeCloseTo(0.52, 1);
    expect(voiceLevel(0)).toBe(1);
  });

  it('rises with the voice and fades out when recording ends', () => {
    const quiet = run(INITIAL_GLOW_STATE, input('listening', 0), 90);
    const loud = run(INITIAL_GLOW_STATE, input('listening', 0.8), 90);
    expect(loud.level).toBeGreaterThan(quiet.level + 0.5);
    expect(glowUniforms(loud, input('listening')).uBloom).toBeGreaterThan(glowUniforms(quiet, input('listening')).uBloom);
    expect(run(loud, input(null), 40).presence).toBe(0);
  });

  it('gathers into a beam while thinking', () => {
    expect(run(INITIAL_GLOW_STATE, input('thinking'), 120).gather).toBeGreaterThan(0.95);
  });

  it('hands the shader complete, finite uniforms', () => {
    const u = glowUniforms(run(INITIAL_GLOW_STATE, input('listening', 1), 50), input('listening', 1));
    expect(u.uLobes).toHaveLength(28);
    expect(u.uColors).toHaveLength(28);
    expect(u.uBand).toHaveLength(16);
    expect(Object.values(u).flatMap(numbers).every(Number.isFinite)).toBe(true);
  });

  // A function without the directive crashes the app as soon as the UI thread calls it.
  it.each(['voice-glow-native/engine.ts', 'border-beam-native/blobShader.ts', 'border-beam-native/rotateShader.ts'])(
    'marks every function in %s as a worklet',
    (file) => {
      const code = readFileSync(join(__dirname, '../../../vendor', file), 'utf8');
      const functions = code.match(/^(export )?function [\s\S]*?\{\n.*$/gm) ?? [];
      expect(functions.length).toBeGreaterThan(0);
      for (const f of functions) expect(f).toMatch(/'worklet';$/);
    },
  );
});
