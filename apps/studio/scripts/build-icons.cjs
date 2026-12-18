#!/usr/bin/env node
// Renders the app and tray icons from the Ortis signpost (build/ortis-mark.svg, exported from Figma
// "The Netizen", node 811:636: black signpost on a white tile, mark = 70 % of the tile).
// src/assets/logo.svg is a copy of the same file.
//
//   NODE_PATH=<repo root>/node_modules/.pnpm/sharp@0.34.5/node_modules node scripts/build-icons.cjs
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const BUILD = path.resolve(__dirname, '..', 'build');
const MARK = fs.readFileSync(path.join(BUILD, 'ortis-mark.svg'), 'utf8');
const D = MARK.match(/<path d="([^"]+)"/)[1];
const [VX, VY, UNITS] = MARK.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);

/** Mark centred at `size` px on a square canvas, optionally on a white rounded tile. */
function svg({ canvas, size, color, tile = null }) {
  const k = size / UNITS;
  const off = (canvas - size) / 2;
  const rect = tile
    ? `<rect x="${tile.inset}" y="${tile.inset}" width="${canvas - 2 * tile.inset}" height="${canvas - 2 * tile.inset}" rx="${tile.radius}" fill="#FFFFFF"/>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas}" height="${canvas}" viewBox="0 0 ${canvas} ${canvas}">${rect}<path transform="translate(${off - VX * k} ${off - VY * k}) scale(${k})" d="${D}" fill="${color}"/></svg>`;
}

async function render(file, opts) {
  await sharp(Buffer.from(svg(opts))).png().toFile(path.join(BUILD, file));
  console.log('wrote', file);
}

(async () => {
  // macOS: Apple's icon grid, an 824 px tile inside 1024 with rounded corners.
  await render('icon.png', { canvas: 1024, size: 824 * 0.7, color: '#000000', tile: { inset: 100, radius: 185 } });
  // Windows: the tile fills the canvas.
  await render('icon-win.png', { canvas: 1024, size: 1024 * 0.7, color: '#000000', tile: { inset: 0, radius: 230 } });
  // Menu bar (macOS template image: black, the system tints it) and Windows tray (white).
  await render('trayTemplate.png', { canvas: 18, size: 18, color: '#000000' });
  await render('trayTemplate@2x.png', { canvas: 36, size: 36, color: '#000000' });
  await render('tray-win.png', { canvas: 32, size: 30, color: '#FFFFFF' });
})();
