#!/usr/bin/env node
/* global __dirname */
/**
 * Writes components/icons/vector/glyphs.json: the SVG paths of every
 * @expo/vector-icons glyph the app names. The app draws these icons as SVG, not
 * from the icon fonts (see components/icons/vector/index.tsx).
 *
 *   node scripts/gen-vector-icons.cjs          write the file
 *   node scripts/gen-vector-icons.cjs --check  exit 1 if the file is out of date
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'components/icons/vector/glyphs.json');
const VENDOR = path.join(path.dirname(require.resolve('@expo/vector-icons/package.json')), 'build/vendor/react-native-vector-icons');

// `scope: 'all'` collects names from the whole source (many are passed on through
// config objects); 'importers' only from files that import the family.
const FAMILIES = {
  Ionicons: 'all',
  Feather: 'all',
  MaterialIcons: 'importers',
  MaterialCommunityIcons: 'importers',
};
const SOURCE_DIRS = ['app', 'components', 'lib', 'constants', 'hooks', 'context', '../web/src/lib', '../web/src/app/api'];

function sourceFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'node_modules' && e.name !== '__tests__') sourceFiles(p, out);
    } else if (/\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

/** Minimal TrueType reader: glyph outlines (glyf), advances (hmtx) and the cmap. */
function readFont(file) {
  const b = fs.readFileSync(file);
  const t = {};
  for (let i = 0; i < b.readUInt16BE(4); i++) {
    const o = 12 + i * 16;
    t[b.toString('latin1', o, o + 4)] = b.readUInt32BE(o + 8);
  }
  const em = b.readUInt16BE(t.head + 18);
  const longLoca = b.readInt16BE(t.head + 50) === 1;
  const ascent = b.readInt16BE(t.hhea + 4);
  const descent = b.readInt16BE(t.hhea + 6);
  const nMetrics = b.readUInt16BE(t.hhea + 34);
  const loca = (g) => (longLoca ? b.readUInt32BE(t.loca + g * 4) : b.readUInt16BE(t.loca + g * 2) * 2);
  const advance = (g) => b.readUInt16BE(t.hmtx + Math.min(g, nMetrics - 1) * 4);

  const cmap = new Map();
  for (let i = 0; i < b.readUInt16BE(t.cmap + 2); i++) {
    const s = t.cmap + b.readUInt32BE(t.cmap + 4 + i * 8 + 4);
    const format = b.readUInt16BE(s);
    if (format === 12) {
      for (let g = 0; g < b.readUInt32BE(s + 12); g++) {
        const o = s + 16 + g * 12;
        const [from, to, id] = [b.readUInt32BE(o), b.readUInt32BE(o + 4), b.readUInt32BE(o + 8)];
        for (let c = from; c <= to; c++) cmap.set(c, id + c - from);
      }
    } else if (format === 4) {
      const n = b.readUInt16BE(s + 6) / 2;
      for (let k = 0; k < n; k++) {
        const end = b.readUInt16BE(s + 14 + k * 2);
        const start = b.readUInt16BE(s + 16 + (n + k) * 2);
        const delta = b.readUInt16BE(s + 16 + (2 * n + k) * 2);
        const ro = s + 16 + (3 * n + k) * 2;
        const range = b.readUInt16BE(ro);
        for (let c = start; c <= end && c !== 0xffff; c++) {
          let id = range ? b.readUInt16BE(ro + range + (c - start) * 2) : c;
          if (id || !range) id = (id + delta) & 0xffff;
          if (id) cmap.set(c, id);
        }
      }
    }
  }

  /** Contours of a glyph as arrays of { x, y, on }. */
  function contours(g, depth = 0) {
    if (loca(g) === loca(g + 1) || depth > 6) return [];
    let o = t.glyf + loca(g);
    const n = b.readInt16BE(o);
    o += 10;
    if (n < 0) {
      const all = [];
      let flags;
      do {
        flags = b.readUInt16BE(o);
        const id = b.readUInt16BE(o + 2);
        o += 4;
        const words = flags & 1;
        if (!(flags & 2)) throw new Error('unsupported composite glyph');
        const dx = words ? b.readInt16BE(o) : b.readInt8(o);
        const dy = words ? b.readInt16BE(o + 2) : b.readInt8(o + 1);
        o += words ? 4 : 2;
        const f = () => ((o += 2), b.readInt16BE(o - 2) / 16384);
        let m = [1, 0, 0, 1];
        if (flags & 8) { const s = f(); m = [s, 0, 0, s]; }
        else if (flags & 64) m = [f(), 0, 0, f()];
        else if (flags & 128) m = [f(), f(), f(), f()];
        for (const c of contours(id, depth + 1)) {
          all.push(c.map((p) => ({ x: m[0] * p.x + m[2] * p.y + dx, y: m[1] * p.x + m[3] * p.y + dy, on: p.on })));
        }
      } while (flags & 32);
      return all;
    }
    const ends = Array.from({ length: n }, (_, i) => b.readUInt16BE(o + i * 2));
    o += n * 2;
    o += 2 + b.readUInt16BE(o);
    const count = n ? ends[n - 1] + 1 : 0;
    const flags = [];
    while (flags.length < count) {
      const f = b[o++];
      flags.push(f);
      if (f & 8) for (let r = b[o++]; r > 0; r--) flags.push(f);
    }
    const axis = (short, same) => {
      let v = 0;
      return flags.map((f) => {
        if (f & short) v += f & same ? b[o++] : -b[o++];
        else if (!(f & same)) { v += b.readInt16BE(o); o += 2; }
        return v;
      });
    };
    const xs = axis(2, 16);
    const ys = axis(4, 32);
    const pts = flags.map((f, i) => ({ x: xs[i], y: ys[i], on: !!(f & 1) }));
    return ends.map((e, i) => pts.slice(i ? ends[i - 1] + 1 : 0, e + 1));
  }

  const r = (v) => String(Math.round(v * 10) / 10);
  const xy = (p) => `${r(p.x)} ${r(ascent - p.y)}`; // SVG's y axis points down
  const mid = (p, q) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, on: true });

  function toPath(g) {
    let d = '';
    for (const c of contours(g)) {
      if (c.length < 2) continue;
      const first = c.findIndex((p) => p.on);
      const pts = first >= 0 ? [...c.slice(first), ...c.slice(0, first)] : [mid(c[c.length - 1], c[0]), ...c];
      d += `M${xy(pts[0])}`;
      for (let i = 1; i < pts.length; i++) {
        if (pts[i].on) { d += `L${xy(pts[i])}`; continue; }
        const next = pts[(i + 1) % pts.length];
        d += `Q${xy(pts[i])} ${xy(next.on ? next : mid(pts[i], next))}`;
        if (next.on) i++;
      }
      d += 'Z';
    }
    return d;
  }
  return { em, height: ascent - descent, cmap, advance, toPath };
}

function build() {
  const files = SOURCE_DIRS.flatMap((d) => sourceFiles(path.join(ROOT, d))).map((f) => fs.readFileSync(f, 'utf8'));
  const literals = (list) => {
    const names = new Set();
    for (const s of list) for (const m of s.matchAll(/['"`]([a-z0-9]+(?:[-_][a-z0-9]+)*)['"`]/g)) names.add(m[1]);
    return names;
  };
  const everywhere = literals(files);
  const out = {};
  for (const [family, scope] of Object.entries(FAMILIES)) {
    const map = JSON.parse(fs.readFileSync(path.join(VENDOR, `glyphmaps/${family}.json`), 'utf8'));
    const font = readFont(path.join(VENDOR, `Fonts/${family}.ttf`));
    const names = scope === 'all' ? everywhere : literals(files.filter((s) => new RegExp(`import[^;]*\\b${family}\\b[^;]*@expo/vector-icons`).test(s)));
    const glyphs = {};
    for (const name of [...names].filter((n) => Object.hasOwn(map, n)).sort()) {
      const id = font.cmap.get(map[name]);
      const d = id && font.toPath(id);
      if (!d) throw new Error(`${family}: no outline for "${name}"`);
      glyphs[name] = font.advance(id) === font.em ? d : [d, font.advance(id)];
    }
    out[family] = { em: font.em, height: font.height, glyphs };
  }
  return `${JSON.stringify(out, null, 1)}\n`;
}

const next = build();
if (process.argv.includes('--check')) {
  if (!fs.existsSync(OUT) || fs.readFileSync(OUT, 'utf8') !== next) {
    console.error('glyphs.json is out of date. Run: node scripts/gen-vector-icons.cjs');
    process.exit(1);
  }
} else {
  fs.writeFileSync(OUT, next);
  const o = JSON.parse(next);
  console.log(Object.entries(o).map(([k, v]) => `${k} ${Object.keys(v.glyphs).length}`).join(', '), `${Math.round(next.length / 1024)} KB`);
}
