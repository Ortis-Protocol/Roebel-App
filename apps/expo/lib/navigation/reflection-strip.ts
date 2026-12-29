/**
 * Pixels of the reflection on the glass pill: a row's pictures mirrored at their lower edge, blurred
 * and fading out downwards. Pure maths, unit-tested; the native half is ./reflection-tiles.
 *
 * Each picture arrives as a blurhash, which already IS a strong blur of it, so nothing is ever
 * decoded or blurred on the JS thread. A strip is cut into tiles of a few cards. A tile also samples
 * the cards next to it, so two tiles meet without a seam.
 */

/** Height of the reflection inside the pill; the icons start below its strong part. */
export const REFLECTION_HEIGHT = 26;
/** Cards per tile. */
export const REFLECTION_TILE_CARDS = 6;
/** One pixel covers this many points across; the image view smooths between them. */
const POINTS_PER_PIXEL = 8;
export const REFLECTION_ROWS = 9;
/** Neighbouring cards melt into each other over this distance on both sides of an edge. */
const EDGE_SOFTNESS = 16;
/** Share of the picture, from its lower edge up, that shows in the reflection. */
const MIRRORED_SHARE = 0.4;
/** Light on glass reads stronger than the averaged photo. */
const SATURATION = 1.35;

export type ReflectionLayout = {
  /** Left edge of the first card in the row's content. */
  start: number;
  cardWidth: number;
  /** Card width plus gap. */
  interval: number;
  /** Width / height of the picture on the card (it is cropped like `contentFit="cover"`). */
  cardAspect: number;
};

export type HashedImage = {
  cols: number;
  rows: number;
  /** cols × rows cosine components, linear RGB triplets. */
  components: Float32Array;
  /** Width / height of the original. */
  aspect: number;
};

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';

function decode83(text: string): number {
  let value = 0;
  for (const char of text) {
    const digit = DIGITS.indexOf(char);
    if (digit < 0) return NaN;
    value = value * 83 + digit;
  }
  return value;
}

function toLinear(value: number): number {
  const v = value / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function toSrgb(value: number): number {
  const v = Math.min(1, Math.max(0, value));
  return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
}

const signedSquare = (v: number) => Math.sign(v) * v * v;

/** Blurhash → its colour components; null for anything malformed. */
export function parseBlurhash(hash: string, aspect: number): HashedImage | null {
  if (hash.length < 6) return null;
  const size = decode83(hash[0]);
  const cols = (size % 9) + 1;
  const rows = Math.floor(size / 9) + 1;
  if (hash.length !== 4 + 2 * cols * rows) return null;
  const max = (decode83(hash[1]) + 1) / 166;
  const components = new Float32Array(cols * rows * 3);
  const dc = decode83(hash.slice(2, 6));
  components[0] = toLinear(dc >> 16);
  components[1] = toLinear((dc >> 8) & 255);
  components[2] = toLinear(dc & 255);
  for (let i = 1; i < cols * rows; i++) {
    const ac = decode83(hash.slice(4 + i * 2, 6 + i * 2));
    components[i * 3] = signedSquare((Math.floor(ac / 361) - 9) / 9) * max;
    components[i * 3 + 1] = signedSquare(((Math.floor(ac / 19) % 19) - 9) / 9) * max;
    components[i * 3 + 2] = signedSquare(((ac % 19) - 9) / 9) * max;
  }
  return components.every(Number.isFinite) ? { cols, rows, components, aspect } : null;
}

/** Adds the picture's linear colour at (u, v), both 0..1, times `weight` to `out`. */
function addSample(image: HashedImage, u: number, v: number, weight: number, out: number[]) {
  for (let j = 0; j < image.rows; j++) {
    const cosV = Math.cos(Math.PI * v * j);
    for (let i = 0; i < image.cols; i++) {
      const basis = Math.cos(Math.PI * u * i) * cosV * weight;
      const at = (j * image.cols + i) * 3;
      out[0] += image.components[at] * basis;
      out[1] += image.components[at + 1] * basis;
      out[2] += image.components[at + 2] * basis;
    }
  }
}

/** How strong the reflection is at a depth (0 = the pill's upper edge, 1 = its end). */
export function reflectionFade(depth: number): number {
  const rest = 1 - Math.min(1, Math.max(0, depth));
  return rest * rest;
}

export function reflectionTileCount(cards: number): number {
  return Math.ceil(cards / REFLECTION_TILE_CARDS);
}

/** A tile's place in the row's content. It starts half a gap before its first card. */
export function reflectionTileFrame(tile: number, layout: ReflectionLayout): { left: number; width: number } {
  const width = REFLECTION_TILE_CARDS * layout.interval;
  return { left: layout.start - (layout.interval - layout.cardWidth) / 2 + tile * width, width };
}

/** The cards a tile needs, one neighbour on each side included. */
export function reflectionTileCards(tile: number, cards: number): { from: number; to: number } {
  const first = tile * REFLECTION_TILE_CARDS;
  return { from: Math.max(0, first - 1), to: Math.min(cards, first + REFLECTION_TILE_CARDS + 1) };
}

/** RGBA pixels (unpremultiplied) of one tile. Cards without a picture stay clear. */
export function reflectionTilePixels(
  tile: number,
  images: readonly (HashedImage | null | undefined)[],
  layout: ReflectionLayout,
): { width: number; height: number; pixels: Uint8Array } {
  const frame = reflectionTileFrame(tile, layout);
  const width = Math.max(1, Math.round(frame.width / POINTS_PER_PIXEL));
  const height = REFLECTION_ROWS;
  const pixels = new Uint8Array(width * height * 4);
  const { from, to } = reflectionTileCards(tile, images.length);

  for (let px = 0; px < width; px++) {
    const x = frame.left + ((px + 0.5) / width) * frame.width;
    const near: { image: HashedImage; u: number; weight: number }[] = [];
    let cover = 0;
    for (let card = from; card < to; card++) {
      const image = images[card];
      if (!image) continue;
      const inside = x - (layout.start + card * layout.interval);
      const beyondEdge = Math.abs(inside - layout.cardWidth / 2) - layout.cardWidth / 2;
      const weight = Math.min(1, Math.max(0, (EDGE_SOFTNESS - beyondEdge) / (2 * EDGE_SOFTNESS)));
      if (weight === 0) continue;
      near.push({ image, u: Math.min(1, Math.max(0, inside / layout.cardWidth)), weight });
      cover += weight;
    }
    if (cover === 0) continue;

    for (let py = 0; py < height; py++) {
      const depth = py / (height - 1);
      const color = [0, 0, 0];
      for (const { image, u, weight } of near) {
        // Same crop as the card: only the middle of the longer side is visible.
        const shownU = Math.min(1, layout.cardAspect / image.aspect);
        const shownV = Math.min(1, image.aspect / layout.cardAspect);
        const v = 1 - depth * MIRRORED_SHARE;
        addSample(image, 0.5 + (u - 0.5) * shownU, 0.5 + (v - 0.5) * shownV, weight / cover, color);
      }
      const rgb = color.map(toSrgb);
      const grey = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
      const at = (py * width + px) * 4;
      for (let c = 0; c < 3; c++) {
        pixels[at + c] = Math.round(Math.min(255, Math.max(0, grey + (rgb[c] - grey) * SATURATION)));
      }
      pixels[at + 3] = Math.round(255 * Math.min(1, cover) * reflectionFade(depth));
    }
  }
  return { width, height, pixels };
}

/**
 * An endless deck as a plain strip: one card before the first and two after the last, so every
 * offset inside one loop has neighbours on both sides.
 */
export function loopedCards<T>(slots: readonly T[]): T[] {
  if (slots.length < 2) return [...slots];
  return [slots[slots.length - 1], ...slots, slots[0], slots[1]];
}
