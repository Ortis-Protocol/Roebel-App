#!/usr/bin/env node
/**
 * Generates every Ortis app icon from the signpost mark (assets/images/ortis-mark.svg, exported
 * from Figma "The Netizen", node 811:636: black signpost on a white tile, mark = 70 % of the tile).
 *
 *   node scripts/build-ortis-icons.cjs            (sharp resolved from node_modules)
 *   SHARP_PATH=/abs/path/to/sharp node scripts/build-ortis-icons.cjs
 *
 * The same path is drawn in components/brand/OrtisMark.tsx (welcome screen, launch animation).
 * Keep ALT_ICONS in sync with APP_ICONS (lib/chat-plus/catalog.ts) and
 * APP_ICON_BACKGROUNDS (app.config.ts).
 */
const fs = require('fs');
const path = require('path');

let sharp;
try {
  sharp = require(process.env.SHARP_PATH || 'sharp');
} catch {
  console.error('sharp not found — set SHARP_PATH to the sharp package directory.');
  process.exit(1);
}

const ROOT = path.resolve(__dirname, '..');
const MARK = fs.readFileSync(path.join(ROOT, 'assets/images/ortis-mark.svg'), 'utf8');
const D = MARK.match(/<path d="([^"]+)"/)[1];
// The mark fills a 40-unit square around this centre (the viewBox of ortis-mark.svg).
const [VX, VY, UNITS] = MARK.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);
const CX = VX + UNITS / 2;
const CY = VY + UNITS / 2;

/** Share of the tile the mark takes in Figma. */
const TILE = 0.7;
/** Android adaptive icons: the launcher shows the middle 72 of 108 dp. */
const ADAPTIVE = (TILE * 72) / 108;
/** PWA maskable icons: the safe zone is the middle 80 %. */
const MASKABLE = TILE * 0.8;

/** Alternate icons: id → [background, mark colour]. 'default' is icon.png itself. */
const ALT_ICONS = {
  nacht: ['#000000', '#FFFFFF'],
  stein: ['#E7E5E4', '#000000'],
  sand: ['#EDE4D3', '#000000'],
  wald: ['#2F4A3A', '#FFFFFF'],
  see: ['#1F3B57', '#FFFFFF'],
  abend: ['#7A3E2B', '#FFFFFF'],
};

/** Square SVG with the mark centred at `share` of the width, on `bg` (null = transparent). */
function svg({ size = 1024, share, color, bg = null, radius = 0 }) {
  const s = UNITS / share;
  const x = CX - s / 2;
  const y = CY - s / 2;
  const tile = bg ? `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${radius * s}" fill="${bg}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${x} ${y} ${s} ${s}">${tile}<path d="${D}" fill="${color}"/></svg>\n`;
}

async function render(file, opts) {
  let image = sharp(Buffer.from(svg(opts)));
  // Opaque files carry no alpha channel (the App Store rejects icons with one).
  if (opts.bg && !opts.radius) image = image.flatten({ background: opts.bg }).removeAlpha();
  await image.png().toFile(path.join(ROOT, file));
  console.log('wrote', file);
}

(async () => {
  const black = '#000000';
  const white = '#FFFFFF';
  // Store icon, PWA icons and the widget badge: the Figma tile.
  await render('assets/images/icon.png', { share: TILE, color: black, bg: white });
  await render('public/icons/apple-touch-icon.png', { size: 180, share: TILE, color: black, bg: white });
  await render('public/icons/icon-192.png', { size: 192, share: TILE, color: black, bg: white });
  await render('public/icons/icon-512.png', { size: 512, share: TILE, color: black, bg: white });
  await render('public/icons/maskable-192.png', { size: 192, share: MASKABLE, color: black, bg: white });
  await render('public/icons/maskable-512.png', { size: 512, share: MASKABLE, color: black, bg: white });
  await render('assets/widgets/app-badge.png', { size: 72, share: TILE, color: black, bg: white });
  // Browser tab: rounded tile.
  await render('assets/images/favicon.png', { size: 48, share: TILE, color: black, bg: white, radius: 0.22 });
  // Android adaptive icon (background = white, app.config.ts) and the themed-icon silhouette.
  await render('assets/images/adaptive-icon.png', { share: ADAPTIVE, color: black });
  await render('assets/images/adaptive-icon-monochrome.png', { share: ADAPTIVE, color: white });
  // Native splash marks (light + dark): 200 dp image in which the mark takes 60 %. AnimatedSplash
  // draws the mark at the same size.
  await render('assets/images/splash-icon.png', { share: 0.6, color: black });
  await render('assets/images/splash-icon-dark.png', { share: 0.6, color: white });
  // Android status bar: white silhouette (only the alpha is used).
  await render('assets/images/notification-icon.png', { size: 256, share: 0.92, color: white });
  for (const [id, [bg, color]] of Object.entries(ALT_ICONS)) {
    await render(`assets/images/app-icons/${id}.png`, { share: TILE, color, bg });
    await render(`assets/images/app-icons/${id}-fg.png`, { share: ADAPTIVE, color });
  }
  // Layer of the iOS 26 icon (assets/brand/AppIcon.icon); the white fill is set in its icon.json.
  const layer = path.join(ROOT, 'assets/brand/AppIcon.icon/Assets/signpost.svg');
  fs.mkdirSync(path.dirname(layer), { recursive: true });
  fs.writeFileSync(layer, svg({ share: TILE, color: black }));
  console.log('wrote assets/brand/AppIcon.icon/Assets/signpost.svg');
})();
