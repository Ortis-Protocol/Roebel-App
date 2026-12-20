#!/usr/bin/env node
// Adds or replaces one illustrated map icon in Supabase (table map_icons), the only
// place the app and the web admin read icons from.
//
//   1. Nano Banana Pro draws one object on white, with existing icons as style reference
//   2. recraft removes the background
//   3. the object is checked for clipping, trimmed, centred and uploaded (pin 108 px, large 216 px)
//
// Usage (from the repo root; needs NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, KIE_API_KEY):
//   NODE_PATH=node_modules/.pnpm/sharp@0.34.5/node_modules \
//     node --env-file=apps/web/.env.local scripts/map-icons/upload.mjs <id> <emoji> "<Label>" "<object description>"
//   … upload.mjs <id> <emoji> "<Label>" --master <transparent.png> [--sort <n>]   (skips generation)
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

const sharp = createRequire(import.meta.url)('sharp');
const SUPABASE = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE || !SERVICE_KEY) throw new Error('NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing');
const dbHeaders = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` };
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
  const res = await fetch(`${SUPABASE}/rest/v1/map_icons?select=image_url&id=in.(${STYLE_ICONS.join(',')})`, { headers: dbHeaders });
  if (!res.ok) throw new Error(`map_icons: ${res.status} ${await res.text()}`);
  const layers = await Promise.all(
    (await res.json()).map(async (row, i) => ({
      input: await sharp(Buffer.from(await (await fetch(row.image_url)).arrayBuffer())).resize(400, 400).toBuffer(),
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

async function store(id, hash, suffix, png) {
  const file = `map-markers/icons/${id}-${hash}${suffix}.png`;
  const res = await fetch(`${SUPABASE}/storage/v1/object/images/${file}`, {
    method: 'POST',
    headers: { ...dbHeaders, 'Content-Type': 'image/png', 'Cache-Control': 'max-age=31536000', 'x-upsert': 'true' },
    body: png,
  });
  if (!res.ok) throw new Error(`storage: ${res.status} ${await res.text()}`);
  return `${SUPABASE}/storage/v1/object/public/images/${file}`;
}

async function publish({ id, emoji, label, sort }, master) {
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
  const large = await sharp(square).resize(216, 216).png({ compressionLevel: 9 }).toBuffer();
  const pin = await sharp(square).resize(108, 108).png({ compressionLevel: 9 }).toBuffer();
  const hash = createHash('sha256').update(large).digest('hex').slice(0, 10);
  const row = {
    id,
    emoji: emoji.replace(/\uFE0F/g, ''),
    label,
    pin_url: await store(id, hash, '-pin', pin),
    image_url: await store(id, hash, '', large),
    updated_at: new Date().toISOString(),
    ...(sort === undefined ? {} : { sort }),
  };
  const res = await fetch(`${SUPABASE}/rest/v1/map_icons?on_conflict=id`, {
    method: 'POST',
    headers: { ...dbHeaders, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify(row),
  });
  if (!res.ok) throw new Error(`map_icons: ${res.status} ${await res.text()}`);
}

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const masterFile = option('--master');
const sort = option('--sort');
const [id, emoji, label, description] = args;
if (!id || !emoji || !label || !(description || masterFile)) throw new Error('usage: see the top of this file');
const master = masterFile ? fs.readFileSync(masterFile) : await generate(id, description);
await publish({ id, emoji, label, sort: sort === undefined ? undefined : Number(sort) }, master);
console.log('✓', id);
