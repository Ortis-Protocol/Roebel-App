// Artwork of a look a person gave their agent in the chat: one transparent figure becomes the avatar tile, the
// stage figure and the picture shown in the chat. PNG and JPEG only, because those can carry the AI Act marking.
import type { Sharp } from "sharp";
import { markSyntheticImage } from "../../images/ai-marking";

export const LOOK_TILE_SIZE = 512;
export const LOOK_FIGURE_HEIGHT = 960;
export const LOOK_CARD = { width: 768, height: 1024 } as const;
const DEFAULT_BUST_SHARE = 0.42;

export interface LookArt {
  /** 512² JPEG, head and shoulders on the colour. */
  tile: Uint8Array;
  /** Transparent PNG figure. */
  figure: Uint8Array;
  /** 3:4 JPEG, whole figure on the colour. */
  card: Uint8Array;
}

/** The result has no usable figure: empty, or the model painted a background. */
export class LookArtError extends Error {}

/**
 * Square crop around the head, centred on it so a tail or prop does not push the face aside. `left` may be
 * negative (the caller pads). Same rule as bust() in scripts/gen-agent-character.mjs.
 */
export function bustBox(
  alpha: Uint8Array, width: number, height: number, share: number = DEFAULT_BUST_SHARE,
): { left: number; side: number; top: number } {
  const rows = Math.round(height * 0.28);
  let min = width;
  let max = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < width; x++) {
      if (alpha[y * width + x] > 128) {
        if (x < min) min = x;
        if (x > max) max = x;
      }
    }
  }
  if (max <= min) { min = 0; max = width; }
  const side = Math.round(Math.min(height * 0.66, Math.max((max - min) * 1.25, height * share)));
  return { left: Math.round((min + max) / 2 - side / 2), side, top: Math.round(side * 0.07) };
}

/** True when the corners are see-through, i.e. the figure really is cut out. */
export function hasClearCorners(alpha: Uint8Array, width: number, height: number): boolean {
  const corners = [0, width - 1, (height - 1) * width, height * width - 1];
  return corners.every((i) => alpha[i] < 16);
}

export async function buildLookArt(source: Uint8Array, color: string, opts: { bustShare?: number; generator: string }): Promise<LookArt> {
  const sharp = (await import("sharp")).default;
  const clear = { r: 0, g: 0, b: 0, alpha: 0 };
  const alphaOf = (img: Sharp) => img.ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });

  const raw = await alphaOf(sharp(source));
  if (!hasClearCorners(raw.data, raw.info.width, raw.info.height)) throw new LookArtError("background not transparent");
  let trimmed: Buffer;
  try {
    trimmed = await sharp(source).ensureAlpha().trim({ background: clear, threshold: 10 }).png().toBuffer();
  } catch {
    throw new LookArtError("empty figure");
  }
  const { data: alpha, info } = await alphaOf(sharp(trimmed));
  const { width, height } = info;
  if (width < 100 || height < 200) throw new LookArtError("figure too small");

  const box = bustBox(alpha, width, height, opts.bustShare);
  const x0 = Math.max(0, box.left);
  const x1 = Math.min(width, box.left + box.side);
  const head = await sharp(trimmed)
    .extract({ left: x0, top: 0, width: x1 - x0, height: Math.min(height, box.side - box.top) })
    .extend({ top: box.top, bottom: 0, left: x0 - box.left, right: box.left + box.side - x1, background: clear })
    .png().toBuffer();

  const mark = (b: Buffer) => markSyntheticImage(new Uint8Array(b), opts.generator).bytes;
  const tile = await sharp(head).resize(LOOK_TILE_SIZE, LOOK_TILE_SIZE, { fit: "cover", position: "top" })
    .flatten({ background: color }).jpeg({ quality: 88 }).toBuffer();
  const figure = await sharp(trimmed).resize({ height: LOOK_FIGURE_HEIGHT }).png({ palette: true, quality: 90, compressionLevel: 9 }).toBuffer();
  const inner = await sharp(trimmed)
    .resize({ width: LOOK_CARD.width - 96, height: LOOK_CARD.height - 96, fit: "contain", background: clear }).png().toBuffer();
  // flatten runs before extend inside one sharp pipeline, so the margin needs the colour itself.
  const card = await sharp(inner).flatten({ background: color })
    .extend({ top: 48, bottom: 48, left: 48, right: 48, background: color }).jpeg({ quality: 88 }).toBuffer();
  return { tile: mark(tile), figure: mark(figure), card: mark(card) };
}
