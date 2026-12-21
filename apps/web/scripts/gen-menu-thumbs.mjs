#!/usr/bin/env node
// Small list thumbnails for menu photos (menu_items + special_menu_items).
//
// Lists show menu photos at 96-160 px, but every row used to pull the full ~270 KB photo because
// image_thumb_url was never filled. This script writes a 480 px JPEG next to each photo
// (<name>_thumb.jpg, same bucket) and stores its URL in image_thumb_url.
//
// Idempotent: only rows with a photo and no thumbnail are touched, so run it again after new
// photos come in (upload paths clear image_thumb_url when image_url changes).
//
// Usage (from apps/web, reads .env.local):
//   node --env-file=.env.local scripts/gen-menu-thumbs.mjs [--dry-run]
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';

const require = createRequire(import.meta.url);
const sharp = require('sharp');

const THUMB_WIDTH = 480;
const QUALITY = 72;
const TABLES = ['menu_items', 'special_menu_items'];
const CONCURRENCY = 6;
const dryRun = process.argv.includes('--dry-run');

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required (use --env-file=.env.local).');
  process.exit(1);
}
const supabase = createClient(url, key, { auth: { persistSession: false } });

/** "…/storage/v1/object/public/<bucket>/<path>" → { bucket, path } */
function storagePath(publicUrl) {
  const m = /\/storage\/v1\/object\/public\/([^/]+)\/([^?]+)/.exec(publicUrl);
  return m ? { bucket: m[1], path: decodeURIComponent(m[2]) } : null;
}

async function makeThumb(table, row) {
  const src = storagePath(row.image_url);
  if (!src) return 'skip (not a storage URL)';
  const res = await fetch(row.image_url);
  if (!res.ok) return `skip (download ${res.status})`;
  const input = Buffer.from(await res.arrayBuffer());
  const output = await sharp(input)
    .rotate()
    .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
    .jpeg({ quality: QUALITY, mozjpeg: true })
    .toBuffer();
  const thumbPath = src.path.replace(/\.[a-z0-9]+$/i, '') + '_thumb.jpg';
  if (dryRun) return `dry ${Math.round(input.length / 1024)} KB → ${Math.round(output.length / 1024)} KB`;

  const { error: upErr } = await supabase.storage
    .from(src.bucket)
    .upload(thumbPath, output, { contentType: 'image/jpeg', upsert: true, cacheControl: '31536000' });
  if (upErr) return `fail upload: ${upErr.message}`;
  const thumbUrl = supabase.storage.from(src.bucket).getPublicUrl(thumbPath).data.publicUrl;
  // Only fill the thumbnail if the photo did not change while we worked.
  const { error: updErr } = await supabase
    .from(table)
    .update({ image_thumb_url: thumbUrl })
    .eq('id', row.id)
    .eq('image_url', row.image_url);
  if (updErr) return `fail update: ${updErr.message}`;
  return `${Math.round(input.length / 1024)} KB → ${Math.round(output.length / 1024)} KB`;
}

let total = 0;
let saved = 0;
for (const table of TABLES) {
  const { data, error } = await supabase
    .from(table)
    .select('id, image_url')
    .not('image_url', 'is', null)
    .is('image_thumb_url', null);
  if (error) {
    console.error(`${table}: ${error.message}`);
    continue;
  }
  console.log(`${table}: ${data.length} photos without a thumbnail`);
  for (let i = 0; i < data.length; i += CONCURRENCY) {
    const batch = data.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map((row) => makeThumb(table, row).catch((e) => `fail: ${e.message}`)),
    );
    results.forEach((r, j) => {
      total++;
      if (!r.startsWith('fail') && !r.startsWith('skip')) saved++;
      if (r.startsWith('fail') || r.startsWith('skip')) console.log(`  ${batch[j].id}: ${r}`);
    });
    process.stdout.write(`  ${Math.min(i + CONCURRENCY, data.length)}/${data.length}\r`);
  }
  console.log('');
}
console.log(`done: ${saved}/${total} thumbnails${dryRun ? ' (dry run)' : ''}`);
