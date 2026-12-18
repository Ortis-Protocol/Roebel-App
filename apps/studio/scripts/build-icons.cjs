#!/usr/bin/env node
// Renders the app and tray icons from the Ortis signpost (build/ortis-mark.svg, exported from Figma
// "The Netizen", node 815:33: signpost on a white tile, mark = 70 % of the tile, filled with a soft
// dark gradient and lifted by a light drop shadow). The app icons get the gradient and the shadow;
// the tray icons stay flat because the system tints them.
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

// Figma fills the mark with #131313 → #000000 at 90 % over the white tile, top of the mark to the
// foot of the pole (which the frame cuts off). Same colours, opaque.
const DEFS = `<defs><linearGradient id="ink" gradientUnits="userSpaceOnUse" x1="0" y1="9" x2="0" y2="59.388"><stop stop-color="#2B2B2B"/><stop offset="1" stop-color="#1A1A1A"/></linearGradient><filter id="soft" filterUnits="userSpaceOnUse" x="-20" y="-20" width="100" height="110"><feGaussianBlur stdDeviation="2"/></filter><clipPath id="frame"><rect x="5" y="9" width="47" height="40"/></clipPath></defs>`;
// Figma: two drop shadows (y 4, blur 4, black 8 %), the inner one cut off at the frame of the mark.
const SHADOW = `<g filter="url(#soft)" opacity="0.08"><path d="${D}" transform="translate(0 4)"/></g><g clip-path="url(#frame)"><g filter="url(#soft)" opacity="0.08"><path d="${D}" transform="translate(0 4)"/></g></g>`;

/** Mark centred at `size` px on a square canvas, optionally on a white rounded tile (then shaded). */
function svg({ canvas, size, color, tile = null }) {
  const k = size / UNITS;
  const off = (canvas - size) / 2;
  const place = `translate(${off - VX * k} ${off - VY * k}) scale(${k})`;
  if (tile) {
    const side = canvas - 2 * tile.inset;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas}" height="${canvas}" viewBox="0 0 ${canvas} ${canvas}">${DEFS}<clipPath id="tile"><rect x="${tile.inset}" y="${tile.inset}" width="${side}" height="${side}" rx="${tile.radius}"/></clipPath><rect x="${tile.inset}" y="${tile.inset}" width="${side}" height="${side}" rx="${tile.radius}" fill="#FFFFFF"/><g clip-path="url(#tile)"><g transform="${place}">${SHADOW}<path d="${D}" fill="url(#ink)"/></g></g></svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas}" height="${canvas}" viewBox="0 0 ${canvas} ${canvas}"><path transform="${place}" d="${D}" fill="${color}"/></svg>`;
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
