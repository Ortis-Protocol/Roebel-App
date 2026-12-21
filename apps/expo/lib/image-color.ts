/**
 * Picks a dark, calm "brand" colour out of a photo for the restaurant hero band (the colour the
 * photo fades into under the name, as in delivery apps). The photo is decoded with Skia, drawn
 * into a 24×24 surface and averaged; the lower half of the photo counts most, because that is
 * where the band continues it. The result is darkened and desaturated so white text always reads.
 *
 * Skia is required lazily behind skiaAvailable(): binaries without it get `null` (callers then
 * keep their neutral fallback). Results are cached per URL for the session.
 */
import { useEffect, useState } from 'react';
import { Image } from 'expo-image';
import { skiaAvailable } from '@/lib/card-design/skia-available';

/** Neutral band colour until (or when no) photo colour is known. */
export const HERO_FALLBACK_COLOR = '#2E3238';

const SAMPLE = 24;
const cache = new Map<string, string | null>();
const pending = new Map<string, Promise<string | null>>();

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = (p: number, q: number, t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  let r = l, g = l, b = l;
  if (s > 0) {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue(p, q, h + 1 / 3);
    g = hue(p, q, h);
    b = hue(p, q, h - 1 / 3);
  }
  const hex = (v: number) => Math.round(v * 255).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/** RGBA pixels (SAMPLE×SAMPLE) → band colour. Exported for tests. */
export function bandColorFromPixels(px: ArrayLike<number>, size = SAMPLE): string | null {
  let r = 0, g = 0, b = 0, w = 0;
  for (let y = 0; y < size; y++) {
    // Lower half weighs three times as much as the upper half.
    const rowWeight = y >= size / 2 ? 3 : 1;
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const [, s, l] = rgbToHsl(px[i], px[i + 1], px[i + 2]);
      // Near-white plates and near-black shadows say little about the photo's mood.
      if (l > 0.93 || l < 0.05) continue;
      const weight = rowWeight * (0.35 + s);
      r += px[i] * weight; g += px[i + 1] * weight; b += px[i + 2] * weight;
      w += weight;
    }
  }
  if (w === 0) return null;
  const [h, s, l] = rgbToHsl(r / w, g / w, b / w);
  // Dark and muted: white text on it stays above 7:1, the photo stays the loudest thing.
  return hslToHex(h, Math.min(s, 0.42), Math.min(Math.max(l * 0.55, 0.17), 0.27));
}

async function localUri(uri: string): Promise<string> {
  // The hero pager already downloaded the photo: read expo-image's disk copy instead of fetching again.
  try {
    const path = await Image.getCachePathAsync(uri);
    if (path) return path.startsWith('file://') ? path : `file://${path}`;
  } catch {
    // older expo-image or not cached yet
  }
  return uri;
}

async function extract(uri: string): Promise<string | null> {
  if (!skiaAvailable()) return null;
  const { Skia, ColorType, AlphaType } = require('@shopify/react-native-skia');
  const data = await Skia.Data.fromURI(await localUri(uri));
  const image = Skia.Image.MakeImageFromEncoded(data);
  if (!image) return null;
  const surface = Skia.Surface.Make(SAMPLE, SAMPLE);
  if (!surface) return null;
  surface.getCanvas().drawImageRect(
    image,
    Skia.XYWHRect(0, 0, image.width(), image.height()),
    Skia.XYWHRect(0, 0, SAMPLE, SAMPLE),
    Skia.Paint(),
  );
  surface.flush();
  const pixels = surface.makeImageSnapshot().readPixels(0, 0, {
    width: SAMPLE,
    height: SAMPLE,
    colorType: ColorType.RGBA_8888,
    alphaType: AlphaType.Unpremul,
  });
  return pixels ? bandColorFromPixels(pixels) : null;
}

export function imageBandColor(uri: string): Promise<string | null> {
  if (cache.has(uri)) return Promise.resolve(cache.get(uri) ?? null);
  let p = pending.get(uri);
  if (!p) {
    p = extract(uri)
      .catch(() => null)
      .then((c) => {
        cache.set(uri, c);
        pending.delete(uri);
        return c;
      });
    pending.set(uri, p);
  }
  return p;
}

/** Band colour for a photo; `null` until known (or when it can't be read). */
export function useImageBandColor(uri: string | null | undefined): string | null {
  const [color, setColor] = useState<string | null>(() => (uri ? cache.get(uri) ?? null : null));
  useEffect(() => {
    if (!uri) {
      setColor(null);
      return undefined;
    }
    let alive = true;
    if (cache.has(uri)) setColor(cache.get(uri) ?? null);
    else void imageBandColor(uri).then((c) => alive && setColor(c));
    return () => {
      alive = false;
    };
  }, [uri]);
  return color;
}
