#!/usr/bin/env node
// New agent character from a design reference, in the house style of the existing agents.
//
//   1. Nano Banana Pro redraws the reference as a full figure in the textured gouache style of Klaas + Otto
//   2. GPT Image 2.6 cuts the figure out (transparent PNG master)
//   3. sharp builds public/agents/<id>/{full.webp, tile.webp, mail.png, card.png} and, with --studio <dir>,
//      the Studio bundle <dir>/<id>-tile.webp (256²) + <id>-full.webp (720 px tall)
//
// Usage (from the repo root):
//   KIE_API_KEY=… NODE_PATH=node_modules/.pnpm/sharp@0.34.5/node_modules \
//     node apps/web/scripts/gen-agent-character.mjs <id> <#colour> <reference.png> "<character description>" [--studio <dir>] [--master <png>]
//       [--storybook] [--bust <share>]
//
// Redrawn a live figure? Raise AGENT_ART_VERSION in apps/expo/lib/chat/characters.ts (phones cache by URL).
// --storybook (default unless STYLE_REFS is set) draws in the flat contour style of Mia, Bela and Emil instead (reference '-').
// --master skips generation and rebuilds the derived files from an existing transparent PNG.
// The master is written to $TMPDIR/agent-<id>-master.png (keep it outside git, like the other masters).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sharp = require('sharp');

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
// Share cards (PNG) of two existing agents; kie moderation rejected the WebP figures and temp-uploaded copies.
const STYLE_REFS = (process.env.STYLE_REFS ?? 'https://www.roebel.app/agents/klaas/card.png,https://www.roebel.app/agents/otto/card.png').split(',');
const STORYBOOK_REFS = ['mia', 'bela', 'emil'].map((id) => `https://www.roebel.app/agents/${id}/card.png`);
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };

function readKey() {
  if (process.env.KIE_API_KEY) return process.env.KIE_API_KEY.trim();
  const m = /^KIE_API_KEY=(.+)$/m.exec(fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8'));
  if (m) return m[1].trim();
  throw new Error('KIE_API_KEY missing');
}
const KEY = readKey();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function kie(pathname, init) {
  const res = await fetch(`https://api.kie.ai/api/v1${pathname}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
  });
  const body = await res.json();
  if (body.code !== 200) throw new Error(`kie ${pathname}: ${body.code} ${body.msg}`);
  return body.data;
}

async function runTask(label, model, input) {
  const { taskId } = await kie('/jobs/createTask', { method: 'POST', body: JSON.stringify({ model, input }) });
  for (let i = 0; i < 120; i++) {
    await sleep(6000);
    const d = await kie(`/jobs/recordInfo?taskId=${taskId}`);
    if (d.state === 'success') return JSON.parse(d.resultJson).resultUrls[0];
    if (d.state === 'fail') throw new Error(`${label} failed: ${d.failMsg}`);
  }
  throw new Error(`${label} timed out (${taskId})`);
}

/** Uploads a local file to kie's temp storage (3 days) and returns its URL. */
export async function kieUpload(file) {
  const mime = file.endsWith('.webp') ? 'image/webp' : file.endsWith('.jpg') ? 'image/jpeg' : 'image/png';
  const res = await fetch('https://kieai.redpandaai.co/api/file-base64-upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({
      base64Data: `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`,
      uploadPath: 'agents',
      fileName: `${Date.now()}-${path.basename(file)}`,
    }),
  });
  const body = await res.json();
  if (!body.success) throw new Error(`upload: ${body.msg}`);
  return body.data.downloadUrl;
}

async function download(url, file) {
  fs.writeFileSync(file, Buffer.from(await (await fetch(url)).arrayBuffer()));
  return file;
}

/**
 * Head and shoulders for the avatar tile: centred on the head (a tail or a prop must not push it aside).
 * Same rule as bustBox in src/lib/chat/agent/look-art.ts, which crops the looks people make in the chat.
 * `share` = least height of the crop as a share of the figure (--bust, for tall ears or a long neck).
 */
async function bust(trimmed, w, h, share = 0.42) {
  const alpha = await sharp(trimmed).ensureAlpha().extractChannel(3).raw().toBuffer();
  const rows = Math.round(h * 0.28);
  let min = w;
  let max = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < w; x++) {
      if (alpha[y * w + x] > 128) {
        if (x < min) min = x;
        if (x > max) max = x;
      }
    }
  }
  const side = Math.round(Math.min(h * 0.66, Math.max((max - min) * 1.25, h * share)));
  const left = Math.round((min + max) / 2 - side / 2);
  const top = Math.round(side * 0.07);
  const x0 = Math.max(0, left);
  const x1 = Math.min(w, left + side);
  return sharp(trimmed)
    .extract({ left: x0, top: 0, width: x1 - x0, height: side - top })
    .extend({ top, bottom: 0, left: x0 - left, right: left + side - x1, background: CLEAR })
    .png().toBuffer();
}

async function build(id, color, masterFile, studioDir, bustShare) {
  const { data: trimmed, info } = await sharp(masterFile).trim().png().toBuffer({ resolveWithObject: true });
  const webOut = path.join(ROOT, 'public', 'agents', id);
  fs.mkdirSync(webOut, { recursive: true });
  const head = await bust(trimmed, info.width, info.height, bustShare);

  await sharp(trimmed).resize({ height: 1600, withoutEnlargement: false }).webp({ quality: 84, alphaQuality: 90 }).toFile(path.join(webOut, 'full.webp'));
  const tileHead = await sharp(head).resize(512, 512, { fit: 'cover', position: 'top' }).png().toBuffer();
  await sharp({ create: { width: 512, height: 512, channels: 4, background: color } }).composite([{ input: tileHead }]).flatten({ background: color }).webp({ quality: 86 }).toFile(path.join(webOut, 'tile.webp'));
  const headSmall = await sharp(head).resize(132, 132, { fit: 'cover', position: 'top' }).png().toBuffer();
  await sharp({ create: { width: 132, height: 132, channels: 4, background: color } }).composite([{ input: headSmall }]).png({ compressionLevel: 9, palette: true }).toFile(path.join(webOut, 'mail.png'));
  const figure = await sharp(trimmed).resize({ height: 560 }).png().toBuffer();
  const fw = (await sharp(figure).metadata()).width;
  await sharp({ create: { width: 1200, height: 630, channels: 4, background: color } })
    .composite([{ input: figure, left: Math.round((1200 - fw) / 2), top: 50 }])
    .png({ compressionLevel: 9 }).toFile(path.join(webOut, 'card.png'));

  if (studioDir) {
    fs.mkdirSync(studioDir, { recursive: true });
    await sharp(head).resize(256, 256, { fit: 'cover', position: 'top' }).webp({ quality: 86, alphaQuality: 90 }).toFile(path.join(studioDir, `${id}-tile.webp`));
    await sharp(trimmed).resize({ height: 720 }).webp({ quality: 86, alphaQuality: 90 }).toFile(path.join(studioDir, `${id}-full.webp`));
  }
  console.log(`✓ built ${id} → ${webOut}${studioDir ? ` + ${studioDir}` : ''}`);
}

/**
 * Second family (2026-12: Bruno, Mia, Fiete, …): flat storybook look with thin contours. Existing figures are
 * the style reference; recraft cuts the white background away. About 19 kie credits.
 */
async function storybookMaster(id, description) {
  const stillUrl = await runTask(`${id}/still`, 'nano-banana-pro', {
    prompt:
      `The attached images are a STYLE REFERENCE only. Draw ONE brand-new, original character in exactly that art style: ${description}. ` +
      'Style, matched closely: very simple chunky silhouette with slightly angular faceted edges, large simple head, ' +
      'minimal detail, short limbs with mitten hands without fingers, very thin dark contour line, flat colours with ' +
      'one soft warm shadow tone and gentle colour gradients, tiny black dot eyes, storybook game concept art. ' +
      'No backpack, no bag, no straps. Not a copy of any reference character. Exactly one full-body figure standing ' +
      'upright, three-quarter front view, centred with margin, complete from head to feet. Plain flat pure white ' +
      'background, no ground shadow, no text, no numbers.',
    image_input: STORYBOOK_REFS,
    aspect_ratio: '3:4',
    resolution: '2K',
    output_format: 'png',
  });
  console.log('still →', await download(stillUrl, path.join(os.tmpdir(), `agent-${id}-still.png`)));
  const cutUrl = await runTask(`${id}/cutout`, 'recraft/remove-background', { image: stillUrl });
  const master = await download(cutUrl, path.join(os.tmpdir(), `agent-${id}-master.png`));
  console.log('master →', master);
  return master;
}

async function main() {
  const args = process.argv.slice(2);
  const take = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args.splice(i, 2)[1] : null;
  };
  const studioDir = take('--studio');
  let master = take('--master');
  const bustShare = Number(take('--bust')) || undefined;
  const storybookAt = args.indexOf('--storybook');
  // Every live figure is storybook since 2026-12-19; the gouache recipe needs its own STYLE_REFS.
  const storybook = (storybookAt >= 0 && !!args.splice(storybookAt, 1)) || !process.env.STYLE_REFS;
  const [id, color, reference, description] = args;
  if (!id || !color) throw new Error('usage: <id> <#colour> <reference.png> "<description>" [--studio dir] [--master png]');

  if (!master && storybook) master = await storybookMaster(id, description);
  if (!master) {
    // '-' = no design reference image (describe the character in words instead).
    const refUrl = reference && reference !== '-' ? await kieUpload(reference) : null;
    const stillUrl = await runTask(`${id}/still`, 'nano-banana-pro', {
      prompt:
        `Create a new character for the same illustrated family as the first two images. ${description} ` +
        (refUrl
          ? 'Use the design of the character in the LAST image only as inspiration for its shapes, props and outfit, ' +
            'but redraw it completely in the exact art style of the first two images: '
          : 'Draw it in the exact art style of the two images: ') +
        'soft textured gouache / ' +
        'watercolour painting with visible paper grain and brush texture, flat muted earthy colours, no hard ' +
        'outlines, simple rounded friendly shapes, small solid black dot eyes, gentle smile, cute and calm. ' +
        'Full body, standing, facing the viewer, centred, whole figure visible with margin. Plain pure white ' +
        'background, no shadow, no ground, no text.',
      image_input: refUrl ? [...STYLE_REFS, refUrl] : STYLE_REFS,
      aspect_ratio: '3:4',
      resolution: '2K',
      output_format: 'png',
    });
    const stillFile = await download(stillUrl, path.join(os.tmpdir(), `agent-${id}-still.png`));
    console.log('still →', stillFile);
    const cutUrl = await runTask(`${id}/cutout`, 'gpt-image-2-6/sunburst-image-to-image', {
      prompt:
        'Remove the white background completely and return exactly the same character, pixel-identical in ' +
        'design, colours, texture and proportions, on a fully transparent background. Do not change anything else.',
      input_urls: [stillUrl],
      aspect_ratio: '3:4',
      resolution: '2K',
      quality: 'high',
      background: 'transparent',
      output_format: 'png',
    });
    master = await download(cutUrl, path.join(os.tmpdir(), `agent-${id}-master.png`));
    console.log('master →', master);
  }
  await build(id, color, master, studioDir, bustShare);
}

main().catch((e) => {
  console.error('✗', e.message ?? e);
  process.exitCode = 1;
});
