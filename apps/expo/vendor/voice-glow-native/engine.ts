/**
 * The voice glow's driver: follows the level, breathes, lets the colours flow sideways and gathers
 * them into one sweeping beam while the app is thinking. Port of VoiceGlowEngine.swift with the
 * `mobile` preset. Every function here runs on the UI thread and needs its 'worklet' directive.
 */
import { composedFilterMatrix } from '../border-beam-native/colorMatrix';

export type VoiceGlowMode = 'listening' | 'thinking' | null;

export type GlowState = {
  t: number;
  phase: number;
  level: number;
  presence: number;
  gather: number;
};

export const INITIAL_GLOW_STATE: GlowState = { t: 0, phase: 0, level: 0, presence: 0, gather: 0 };

export type GlowInput = {
  /** Seconds since the last frame. */
  dt: number;
  /** 0–1 loudness. */
  level: number;
  mode: VoiceGlowMode;
  width: number;
  height: number;
  dark: boolean;
  reducedMotion: boolean;
};

// Lobes: x, width, height, wobble group (pt at scale 1).
const LOBES = [
  [0, 74, 46, 0],
  [-36, 54, 40, 1],
  [36, 54, 40, 1],
  [-72, 48, 32, 2],
  [72, 48, 32, 2],
  [-108, 42, 26, 1],
  [108, 42, 26, 1],
];
export const LOBE_COUNT = LOBES.length;

const DARK_COLORS = [[255, 70, 120], [60, 190, 255], [175, 70, 255], [60, 220, 130], [255, 150, 40], [90, 100, 255], [40, 200, 190]];
const LIGHT_COLORS = [[255, 201, 21], [126, 196, 255], [180, 40, 230], [235, 100, 160], [255, 176, 122], [154, 160, 255], [127, 217, 238]];
// Band: core, above, mid, below.
const DARK_BAND = [[255, 255, 255], [255, 70, 80], [90, 255, 150], [80, 140, 255]];
const LIGHT_BAND = [[197, 139, 255], [255, 122, 182], [126, 196, 255], [45, 255, 171]];

// The `mobile` preset.
const SCALE = 1.25;
const REACH = 3;
const SPREAD = 0.45;
const FLOW = 60 * SCALE;
const BEND = 70 * SCALE;
const LOBE_SPACING = 1.35 * SCALE;
const SPAN = 36 * LOBES.length * LOBE_SPACING;
const GLOW_WIDTH = 1.15 * SCALE;
const GLOW_HEIGHT = 2.1 * SCALE;
const RANGE_WIDTH = 1.25 * SCALE;
const RANGE_HEIGHT = 1.2 * SCALE;
const BAND_WIDTH = 2.4 * SCALE;
const BAND_POSITION = 0.35;
const IDLE = 0.32; // Upstream 0.18: too low to show above the composer.
const THRESHOLD = 0.015;
// Upstream 0.325 / 0.86; quicker, so the light moves with each word.
const ATTACK = 0.12;
const RELEASE = 0.45;
const BREATHE_SECONDS = 5.2;

/** Noise gate, then soft saturation, so a shout rounds off instead of clipping. */
export function shapeLevel(raw: number): number {
  'worklet';
  if (!(raw > THRESHOLD)) return 0;
  const t = (raw - THRESHOLD) / (1 - THRESHOLD);
  return Math.min(1, (1 - Math.exp(-3 * t)) / (1 - Math.exp(-3)));
}

/** Fast up, slow down. */
export function follow(prev: number, target: number, dt: number, attack: number, release: number): number {
  'worklet';
  return prev + (target - prev) * (1 - Math.exp(-dt / (target > prev ? attack : release)));
}

function wrapX(x: number): number {
  'worklet';
  const m = (x + SPAN / 2) % SPAN;
  return (m < 0 ? m + SPAN : m) - SPAN / 2;
}

function filterColor(m: number[], c: number[]): number[] {
  'worklet';
  const out = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const v = (m[i * 3] * c[0] + m[i * 3 + 1] * c[1] + m[i * 3 + 2] * c[2]) / 255;
    out[i] = Math.max(0, Math.min(1, v));
  }
  return out;
}

export function stepGlow(prev: GlowState, input: GlowInput): GlowState {
  'worklet';
  const dt = Math.min(0.05, Math.max(0, input.dt));
  const on = input.mode !== null;
  const thinking = input.mode === 'thinking';
  const level = follow(prev.level, input.mode === 'listening' ? shapeLevel(input.level) : 0, dt, ATTACK, RELEASE);
  return {
    t: prev.t + dt,
    phase: input.reducedMotion ? prev.phase : (prev.phase + FLOW * Math.max(level, IDLE / 2) * dt) % SPAN,
    level,
    presence: Math.max(0, Math.min(1, prev.presence + (on ? dt / 0.6 : -dt / 0.5))),
    gather: follow(prev.gather, thinking ? 1 : 0, dt, 0.3, 0.3),
  };
}

/** Shader uniforms of one frame. */
export function glowUniforms(s: GlowState, input: GlowInput) {
  'worklet';
  const { width, height, dark, reducedMotion } = input;
  const breathe = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin((2 * Math.PI * s.t) / BREATHE_SECONDS);
  const voiced = s.level + (1 - s.level) * IDLE * breathe;
  const eff = Math.max(voiced, 0.55 * s.gather);
  const presence = s.presence * s.presence * (3 - 2 * s.presence);
  const glow = 0.15 + 0.85 * eff;

  // Thinking: the gathered beam swings from side to side, wider while it is fast.
  const swing = (2 * Math.PI * s.t) / 2.6;
  const sweep = reducedMotion ? 0 : Math.sin(swing) * s.gather;
  const speed = reducedMotion ? 0 : Math.abs(Math.cos(swing));
  const h = 0.5 + REACH * eff;
  const w = (0.85 + SPREAD * eff) * (1 + 0.3 * speed * s.gather);
  const narrow = 1 - 0.45 * s.gather;
  const centre = width / 2 + sweep * width * 0.32;
  const lift = BEND * eff;

  const hueRange = dark ? 24 : 40;
  const huePhase = reducedMotion ? 0.25 : s.t / (dark ? 12 : 8.5);
  const hue = (dark ? 0 : 5) - hueRange * Math.cos(2 * Math.PI * huePhase);
  const matrix = composedFilterMatrix(hue, dark ? 1.2 : 0.95, dark ? 1.5 : 1.6);

  const palette = dark ? DARK_COLORS : LIGHT_COLORS;
  const lobes: number[] = [];
  const colors: number[] = [];
  for (let i = 0; i < LOBES.length; i++) {
    const lobe = LOBES[i];
    const x = wrapX(lobe[0] * LOBE_SPACING + s.phase);
    const edge = x / (SPAN / 2 + 4);
    // No spectrum available: slow, out-of-phase wobbles keep the colours rippling.
    const wobble = lobe[3] === 0 ? 1 : lobe[3] === 1 ? 0.72 + 0.28 * Math.sin(s.t * 9.1) : 0.6 + 0.4 * Math.sin(s.t * 13.7 + 2);
    const amplitude = (0.6 + 0.7 * s.level * wobble) * Math.max(0, 1 - edge * edge);
    lobes.push(
      centre + x * (1 - 0.6 * s.gather) * w,
      Math.max(1, lobe[1] * GLOW_WIDTH * w),
      Math.max(0.01, lobe[2] * GLOW_HEIGHT * h * amplitude),
      0,
    );
    const c = filterColor(matrix, palette[i]);
    colors.push(c[0], c[1], c[2], 1);
  }

  const bandSource = dark ? DARK_BAND : LIGHT_BAND;
  const band: number[] = [];
  for (let i = 0; i < bandSource.length; i++) {
    const c = filterColor(matrix, bandSource[i]);
    band.push(c[0], c[1], c[2], 1);
  }

  const strength = presence * glow;
  const tailT = Math.min(1, s.gather * 4);
  const split = 0.89 * (0.35 + 0.65 * s.level);
  return {
    uSize: [width, height],
    uLobes: lobes,
    uColors: colors,
    uBand: band,
    // Centre, half width and height of the range the glow is masked to; width of the bloom's.
    uRange: [centre, 170 * RANGE_WIDTH * w * narrow, 64 * RANGE_HEIGHT * h + lift, 200 * RANGE_WIDTH * w * narrow],
    uBloom: 130 * RANGE_HEIGHT * h + lift,
    // Opacity of the inner light, edge line and bloom.
    uLayers: [
      Math.min(1, strength * (dark ? 0.47 : 0.85)),
      Math.min(1, strength * (dark ? 1.16 : 1.2)),
      Math.min(1, strength * (dark ? 0.89 : 0.95)),
    ],
    // Band: apex height, strength, half thickness, lift of its ends.
    uBandShape: [
      Math.min(height * 0.82, (64 * RANGE_HEIGHT * h + lift) * BAND_POSITION),
      Math.min(1, 0.6 * (dark ? 1.8 : 1.7) * eff) * (dark ? 0.42 : 0.4) * presence,
      7 * BAND_WIDTH * (1 + 0.35 * s.level),
      0.62 * (1 - tailT * tailT * (3 - 2 * tailT)),
    ],
    uSplit: [4 * split * SCALE, (4 + 12 * split) * SCALE],
    // Light theme: white wash under the band (half width, height, opacity).
    uWash: [186 * w, 108.5 * h + lift, dark ? 0 : presence * Math.min(1, glow * 2.72)],
    uDark: dark ? 1 : 0,
  };
}
