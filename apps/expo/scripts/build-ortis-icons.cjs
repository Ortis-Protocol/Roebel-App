#!/usr/bin/env node
/**
 * Generates every Ortis app icon from the signpost mark (assets/images/ortis-mark.svg, exported
 * from Figma "The Netizen", node 815:33: signpost on a white tile, mark = 70 % of the tile, filled
 * with a soft dark gradient and lifted by a light drop shadow).
 *
 * Icons get the gradient and the shadow (`shaded`). Silhouettes the system tints or that must match
 * a drawn copy (themed icon, status bar, splash) stay flat.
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

// Figma fills the mark with #131313 → #000000 at 90 % over the white tile, top of the mark to the
// foot of the pole (which the frame cuts off). Same colours, opaque.
const GRADIENT = `<linearGradient id="ink" gradientUnits="userSpaceOnUse" x1="0" y1="9" x2="0" y2="59.388"><stop stop-color="#2B2B2B"/><stop offset="1" stop-color="#1A1A1A"/></linearGradient>`;
// Figma: two drop shadows (y 4, blur 4, black 8 %), the inner one cut off at the frame of the mark.
const SHADOW_DEFS = `<filter id="soft" filterUnits="userSpaceOnUse" x="-20" y="-20" width="100" height="110"><feGaussianBlur stdDeviation="2"/></filter><clipPath id="frame"><rect x="5" y="9" width="47" height="40"/></clipPath>`;
const SHADOW = `<g filter="url(#soft)" opacity="0.08"><path d="${D}" transform="translate(0 4)"/></g><g clip-path="url(#frame)"><g filter="url(#soft)" opacity="0.08"><path d="${D}" transform="translate(0 4)"/></g></g>`;

/**
 * Square SVG with the mark centred at `share` of the width, on `bg` (null = transparent).
 * `shaded` adds the drop shadow, and the gradient when the mark is black.
 */
function svg({ size = 1024, share, color, bg = null, radius = 0, shaded = false, shadow = shaded }) {
  const s = UNITS / share;
  const x = CX - s / 2;
  const y = CY - s / 2;
  const tile = bg ? `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${radius * s}" fill="${bg}"/>` : '';
  const gradient = shaded && color === '#000000';
  const defs = shaded ? `<defs>${gradient ? GRADIENT : ''}${shadow ? SHADOW_DEFS : ''}</defs>` : '';
  const mark = `<path d="${D}" fill="${gradient ? 'url(#ink)' : color}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${x} ${y} ${s} ${s}">${defs}${tile}${shaded && shadow ? SHADOW : ''}${mark}</svg>\n`;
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
  await render('assets/images/icon.png', { shaded: true, share: TILE, color: black, bg: white });
  await render('public/icons/apple-touch-icon.png', { shaded: true, size: 180, share: TILE, color: black, bg: white });
  await render('public/icons/icon-192.png', { shaded: true, size: 192, share: TILE, color: black, bg: white });
  await render('public/icons/icon-512.png', { shaded: true, size: 512, share: TILE, color: black, bg: white });
  await render('public/icons/maskable-192.png', { shaded: true, size: 192, share: MASKABLE, color: black, bg: white });
  await render('public/icons/maskable-512.png', { shaded: true, size: 512, share: MASKABLE, color: black, bg: white });
  await render('assets/widgets/app-badge.png', { shaded: true, size: 72, share: TILE, color: black, bg: white });
  // Browser tab: rounded tile.
  await render('assets/images/favicon.png', { shaded: true, size: 48, share: TILE, color: black, bg: white, radius: 0.22 });
  // Android adaptive icon (background = white, app.config.ts) and the themed-icon silhouette.
  await render('assets/images/adaptive-icon.png', { shaded: true, share: ADAPTIVE, color: black });
  await render('assets/images/adaptive-icon-monochrome.png', { share: ADAPTIVE, color: white });
  // Native splash marks (light + dark): 200 dp image in which the mark takes 60 %. AnimatedSplash
  // draws the mark at the same size.
  await render('assets/images/splash-icon.png', { share: 0.6, color: black });
  await render('assets/images/splash-icon-dark.png', { share: 0.6, color: white });
  // Android status bar: white silhouette (only the alpha is used).
  await render('assets/images/notification-icon.png', { size: 256, share: 0.92, color: white });
  for (const [id, [bg, color]] of Object.entries(ALT_ICONS)) {
    await render(`assets/images/app-icons/${id}.png`, { shaded: true, share: TILE, color, bg });
    await render(`assets/images/app-icons/${id}-fg.png`, { shaded: true, share: ADAPTIVE, color });
  }
  // Layer of the iOS 26 icon (assets/brand/AppIcon.icon); the white fill and the shadow are set in
  // its icon.json.
  const layer = path.join(ROOT, 'assets/brand/AppIcon.icon/Assets/signpost.svg');
  fs.mkdirSync(path.dirname(layer), { recursive: true });
  fs.writeFileSync(layer, svg({ share: TILE, color: black, shaded: true, shadow: false }));
  console.log('wrote assets/brand/AppIcon.icon/Assets/signpost.svg');
})();
