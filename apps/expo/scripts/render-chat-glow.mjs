// Draws the light layers of components/chat/WorkingGlow.tsx into assets/chat-glow/.
// Run: node scripts/render-chat-glow.mjs <path to the sharp package>
// Pre-rendered on purpose: an animated Skia canvas stops updating inside the glass backdrop
// (see `sampling` in components/GlassSurface.tsx), a moving picture does not.
import { Buffer } from 'node:buffer';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const sharp = createRequire(import.meta.url)(resolve(process.argv[2] ?? 'sharp'));
const OUT = join(dirname(fileURLToPath(import.meta.url)), '../assets/chat-glow');
const W = 360;
const H = 380;

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const smooth = (t) => t * t * (3 - 2 * t);
/** Colour at x (0–1) along evenly spaced stops. */
function ramp(stops, x) {
  const p = Math.max(0, Math.min(0.9999, x)) * (stops.length - 1);
  const i = Math.floor(p);
  return mix(stops[i], stops[i + 1], smooth(p - i));
}

/** Light hugging the bottom edge and climbing both sides, thinner the higher it gets. */
function bowl(x, up, lean) {
  const u = up / H;
  const side = (d, reach) => {
    const h = Math.max(0, 1 - u / reach);
    return Math.exp(-Math.pow(d / (3 + 30 * h ** 1.6), 1.25)) * h ** 1.15;
  };
  const left = side(x, 0.98 - Math.max(0, lean) * 0.25);
  const right = side(W - x, 0.98 + Math.min(0, lean) * 0.25);
  const e = Math.abs((2 * x) / W - 1);
  const floor = Math.exp(-Math.pow(up / (48 + 62 * e ** 3.5), 1.7)) * (0.72 + 0.28 * e);
  return 1 - (1 - left) * (1 - right) * (1 - floor);
}

/** Two soft folds of light above the bar. */
function folds(x, up) {
  const t = x / W;
  const ridge = (y, below, above) => {
    const d = up - y;
    return Math.exp(-((d / (d > 0 ? above : below)) ** 2));
  };
  const a = ridge(136 + 22 * Math.sin(t * 5.2 + 0.4), 62, 14) * smooth(Math.min(1, t * 3)) * smooth(Math.min(1, (1 - t) * 2.2));
  const b = ridge(128 + 30 * Math.sin(t * 6.1 + 3.4), 56, 12) * smooth(Math.min(1, t * 2.2)) * smooth(Math.min(1, (1 - t) * 3));
  return [a, b];
}

const THEMES = {
  dark: {
    violet: [150, 104, 255], blue: [58, 112, 255], cyan: [96, 222, 255], teal: [64, 200, 214], pink: [214, 110, 255],
    core: 0.62, alpha: 0.95,
  },
  light: {
    violet: [140, 92, 255], blue: [64, 124, 255], cyan: [48, 196, 246], teal: [60, 206, 210], pink: [226, 104, 240],
    core: 0, alpha: 0.72,
  },
};

for (const [name, c] of Object.entries(THEMES)) {
  const layers = {
    a: (x, up) => [bowl(x, up, 0.4), ramp([c.violet, c.blue, c.blue, c.cyan], x / W)],
    b: (x, up) => [bowl(x, up, -0.4), ramp([c.cyan, c.blue, c.violet, c.pink], x / W)],
    folds: (x, up) => {
      const [p, q] = folds(x, up);
      return [0.45 * (1 - (1 - p) * (1 - q)), ramp([c.teal, c.blue, c.pink], x / W)];
    },
  };
  for (const [layer, at] of Object.entries(layers)) {
    const px = Buffer.alloc(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const [light, colour] = at(x + 0.5, H - y - 0.5);
        const core = layer === 'folds' ? 0 : c.core * light ** 5;
        const rgb = mix(colour, [235, 246, 255], core);
        const i = (y * W + x) * 4;
        for (let k = 0; k < 3; k++) px[i + k] = Math.round(rgb[k]);
        // A little noise hides the steps in the soft tail.
        const alpha = light * c.alpha * 255;
        px[i + 3] = Math.max(0, Math.min(255, Math.round(alpha + (alpha > 1 ? Math.random() - 0.5 : 0))));
      }
    }
    await sharp(px, { raw: { width: W, height: H, channels: 4 } })
      .webp({ quality: 88, alphaQuality: 95 })
      .toFile(join(OUT, `${name}-${layer}.webp`));
  }
}
