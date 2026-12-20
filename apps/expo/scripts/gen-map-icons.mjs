#!/usr/bin/env node
// Illustrated map icons in the miniature-model style (lib/map/marker-art.ts).
//
//   1. Nano Banana Pro draws one object on white, with an existing icon sheet as style reference
//   2. recraft removes the background
//   3. the object is checked for clipping, trimmed, centred and written as assets/map-markers/<id>{,@2x,@3x}.png
//      plus large/<id>.webp for lists and sheets
//
// Usage (from the repo root):
//   KIE_API_KEY=… NODE_PATH=node_modules/.pnpm/sharp@0.34.5/node_modules \
//     node apps/expo/scripts/gen-map-icons.mjs <id> "<object description>"
//   … node apps/expo/scripts/gen-map-icons.mjs <id> --master <transparent.png>   (skip generation)
//
// Then add the emoji → file line to MARKER_ART and MARKER_ART_LARGE.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const sharp = createRequire(import.meta.url)('sharp');
const OUT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../assets/map-markers');
const STYLE_ICONS = ['kirche', 'segeln', 'cafe', 'haus'];
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };
const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.KIE_API_KEY}` };

async function kie(pathname, init) {
  const body = await (await fetch(`https://api.kie.ai/api/v1${pathname}`, { ...init, headers })).json();
  if (body.code !== 200) throw new Error(`kie: ${body.code} ${body.msg}`);
  return body.data;
}

async function run(model, input) {
  const { taskId } = await kie('/jobs/createTask', { method: 'POST', body: JSON.stringify({ model, input }) });
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    const d = await kie(`/jobs/recordInfo?taskId=${taskId}`);
    if (d.state === 'fail') throw new Error(`${model}: ${d.failMsg}`);
    if (d.state === 'success') return JSON.parse(d.resultJson).resultUrls[0];
  }
  throw new Error(`${model}: timed out (${taskId})`);
}

async function upload(buffer, name) {
  const res = await fetch('https://kieai.redpandaai.co/api/file-base64-upload', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      base64Data: `data:image/png;base64,${buffer.toString('base64')}`,
      uploadPath: 'map-icons',
      fileName: `${Date.now()}-${name}.png`,
    }),
  });
  const body = await res.json();
  if (!body.success) throw new Error(`upload: ${body.msg}`);
  return body.data.downloadUrl;
}

async function styleSheet() {
  const layers = await Promise.all(
    STYLE_ICONS.map(async (id, i) => ({
      input: await sharp(path.join(OUT, `${id}@3x.png`)).resize(400, 400).toBuffer(),
      left: 56 + (i % 2) * 512,
      top: 56 + Math.floor(i / 2) * 512,
    }))
  );
  return sharp({ create: { width: 1024, height: 1024, channels: 3, background: '#fff' } }).composite(layers).png().toBuffer();
}

async function generate(id, description) {
  const still = await run('nano-banana-pro', {
    prompt:
      `Exactly ONE single object, centred: ${description}. It fills about 60% of the picture, with wide empty white ` +
      'margin on all four sides, complete from edge to edge, nothing cropped. STYLE exactly as the objects in the ' +
      'attached image (style reference only, do not copy its objects): tiny handcrafted scale-model miniatures from a ' +
      'model-railway town, three-quarter view from slightly above, realistic materials, soft even daylight. Chunky ' +
      'compact proportions, bold silhouette, few details, clear saturated colours, recognisable at 24 pixels. ' +
      'Background: perfectly uniform pure white #FFFFFF. No shadow, no reflection, no base plate, no text, no people.',
    image_input: [await upload(await styleSheet(), 'style')],
    aspect_ratio: '1:1',
    resolution: '1K',
    output_format: 'png',
  });
  const cut = await run('recraft/remove-background', { image: still });
  return Buffer.from(await (await fetch(cut)).arrayBuffer());
}

async function write(id, master) {
  const { data, info } = await sharp(master).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let [x0, y0, x1, y1] = [info.width, info.height, -1, -1];
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * 4 + 3] <= 12) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  if (x1 < 0) throw new Error('empty cut-out');
  if (Math.min(x0, y0, info.width - 1 - x1, info.height - 1 - y1) < 2) throw new Error('object touches the edge: clipped, run again');
  const object = await sharp(master)
    .ensureAlpha()
    .extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 })
    .png()
    .toBuffer();
  const square = await sharp(object)
    .resize(496, 496, { fit: 'contain', background: CLEAR })
    .extend({ top: 8, bottom: 8, left: 8, right: 8, background: CLEAR })
    .png()
    .toBuffer();
  for (const [suffix, px] of [['', 36], ['@2x', 72], ['@3x', 108]]) {
    await sharp(square).resize(px, px).png({ compressionLevel: 9 }).toFile(path.join(OUT, `${id}${suffix}.png`));
  }
  // Lists and sheets draw the icon up to 72 pt.
  await sharp(square).resize(216, 216).webp({ quality: 86, alphaQuality: 95 }).toFile(path.join(OUT, 'large', `${id}.webp`));
}

const [id, arg, file] = process.argv.slice(2);
if (!id || !arg) throw new Error('usage: gen-map-icons.mjs <id> "<description>" | <id> --master <png>');
await write(id, arg === '--master' ? fs.readFileSync(file) : await generate(id, arg));
console.log('✓', id);
