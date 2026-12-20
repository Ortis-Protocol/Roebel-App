import sharp from "sharp";

/** Same format as the pictures from Karten-Icons: 288 px circle with a white ring, transparent corners. */
export const PIN_PX = 288;
const RING_PX = 10;
const INNER_R = PIN_PX / 2 - RING_PX;
/** The logo is measured on a small copy; more pixels do not change the result. */
const WORK_PX = 400;
/** Colour distance (sum of r, g, b) up to which a pixel counts as background. */
const BG_TOLERANCE = 60;
/** Share of the border in one colour from which the background counts as plain. */
const PLAIN_SHARE = 0.65;

type Rgb = [number, number, number];

function distance(data: Buffer, i: number, c: Rgb): number {
  return Math.abs(data[i] - c[0]) + Math.abs(data[i + 1] - c[1]) + Math.abs(data[i + 2] - c[2]);
}

/**
 * Draws any logo as a round map pin. A logo on a plain background is shown
 * whole: the circle takes the background colour and the logo is scaled until
 * its outermost point fits. A picture without a plain background fills the circle.
 */
export async function renderPinImage(input: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(input, { limitInputPixels: 50_000_000 })
    .rotate()
    .resize(WORK_PX, WORK_PX, { fit: "inside" })
    .flatten({ background: "#ffffff" })
    .toColourspace("srgb")
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const raw = { raw: { width: w, height: h, channels: 3 as const } };

  const at = (x: number, y: number) => (y * w + x) * 3;
  const border: number[] = [];
  for (let x = 2; x < w - 2; x++) border.push(at(x, 2), at(x, h - 3));
  for (let y = 2; y < h - 2; y++) border.push(at(2, y), at(w - 3, y));
  // The background is the border colour most of the border shares. Lettering may touch the edge here and there.
  let bg: Rgb = [255, 255, 255];
  let share = 0;
  for (let k = 0; k < 16; k++) {
    const i = border[Math.floor((k * border.length) / 16)];
    const candidate: Rgb = [data[i], data[i + 1], data[i + 2]];
    const hits = border.filter((j) => distance(data, j, candidate) <= BG_TOLERANCE).length / border.length;
    if (hits > share) [bg, share] = [candidate, hits];
  }
  const plain = share >= PLAIN_SHARE;
  // Paper and JPEG noise vary: the mean of the matching border is closer to the real ground than one pixel.
  const matching = border.filter((j) => distance(data, j, bg) <= BG_TOLERANCE);
  bg = [0, 1, 2].map((c) => Math.round(matching.reduce((sum, j) => sum + data[j + c], 0) / matching.length)) as Rgb;

  let ground = "#ffffff";
  let art: Buffer | null = null;
  if (plain) {
    let [x0, y0, x1, y1] = [w, h, -1, -1];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (distance(data, at(x, y), bg) <= BG_TOLERANCE) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    if (x1 >= 0) {
      const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
      let reach = 1;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          if (distance(data, at(x, y), bg) > BG_TOLERANCE) reach = Math.max(reach, Math.hypot(x - cx, y - cy));
        }
      }
      // A square picture that differs from its own background right into the corners (vignette, paper)
      // would end up as a small square inside the circle; it fills the circle instead.
      const square = Math.max(w, h) / Math.min(w, h) < 1.1;
      if (!square || reach < (Math.hypot(w, h) / 2) * 0.97) {
        const scale = (INNER_R * 0.95) / reach;
        const width = Math.max(1, Math.round((x1 - x0 + 1) * scale));
        const height = Math.max(1, Math.round((y1 - y0 + 1) * scale));
        ground = `rgb(${bg.join(",")})`;
        art = await sharp(data, raw)
          .extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 })
          .resize(width, height, { fit: "fill" })
          .png()
          .toBuffer();
      }
    }
  }
  art ??= await sharp(data, raw).resize(INNER_R * 2, INNER_R * 2, { fit: "cover" }).png().toBuffer();

  const c = PIN_PX / 2;
  const circle = (r: number, fill: string) =>
    Buffer.from(`<svg width="${PIN_PX}" height="${PIN_PX}"><circle cx="${c}" cy="${c}" r="${r}" fill="${fill}"/></svg>`);
  const face = await sharp(circle(INNER_R, ground))
    .composite([{ input: art, gravity: "centre" }])
    .png()
    .toBuffer();
  const masked = await sharp(face)
    .composite([{ input: circle(INNER_R, "#fff"), blend: "dest-in" }])
    .png()
    .toBuffer();
  return sharp(circle(c, "#ffffff")).composite([{ input: masked }]).png({ compressionLevel: 9 }).toBuffer();
}

/** Only pictures from our own public storage; anything else would make this an open image proxy. */
export function isOwnStorageImage(src: string, supabaseUrl: string | undefined): boolean {
  if (!supabaseUrl) return false;
  try {
    const url = new URL(src);
    return url.origin === new URL(supabaseUrl).origin && url.pathname.startsWith("/storage/v1/object/public/");
  } catch {
    return false;
  }
}
