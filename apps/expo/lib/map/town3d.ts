/**
 * The 3D town plate behind the map's 2D/3D switch: one glTF model of the whole
 * place (surveyed buildings, streets, water, trees) on a square base, drawn by
 * Mapbox in place of the flat map. Built outside the app from open geodata and
 * served from storage; the `map_3d_town` app setting says where it is and how
 * to place it, so the model can be swapped or re-aligned without an update.
 */
export type Town3d = {
  /** Public URL of the .glb (no query string: the native loader drops it). */
  url: string;
  /** [lng, lat] of the model's origin. */
  center: [number, number];
  /** Degrees around the vertical axis, if the model's north is not the map's. */
  rotation: number;
  scale: number;
  /** Metres to lift (or sink) the model. */
  elevation: number;
  /** Camera when the 3D view opens. */
  zoom: number;
  pitch: number;
  bearing: number;
  /** Source credit the data licences require next to the model. */
  credit: string;
};

const num = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/** Missing, 'false' or malformed settings all mean: no 3D view. */
export function parseTown3d(raw: string | null | undefined): Town3d | null {
  if (!raw) return null;
  let value: any;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const { url, center } = value;
  if (typeof url !== 'string' || !/^https:\/\//.test(url)) return null;
  if (!Array.isArray(center) || center.length !== 2 || !center.every((c) => typeof c === 'number' && Number.isFinite(c))) {
    return null;
  }
  return {
    url,
    center: [center[0], center[1]],
    rotation: num(value.rotation, 0),
    scale: num(value.scale, 1),
    elevation: num(value.elevation, 0),
    zoom: num(value.zoom, 13),
    pitch: Math.min(Math.max(num(value.pitch, 55), 0), 80),
    bearing: num(value.bearing, 0),
    credit: typeof value.credit === 'string' ? value.credit : '',
  };
}

/**
 * Style for the 3D view: no base map, only a plain ground colour and a sun,
 * so the plate reads as a model on a table. Glyphs stay for the pin labels.
 */
export function town3dStyleJSON(isDark: boolean): string {
  return JSON.stringify({
    version: 8,
    name: 'town-3d',
    glyphs: 'mapbox://fonts/mapbox/{fontstack}/{range}.pbf',
    sources: {},
    layers: [
      {
        id: 'town-3d-ground',
        type: 'background',
        paint: { 'background-color': isDark ? '#101114' : '#E9F1F7' },
      },
    ],
    lights: [
      { id: 'town-3d-ambient', type: 'ambient', properties: { color: '#ffffff', intensity: 0.55 } },
      {
        id: 'town-3d-sun',
        type: 'directional',
        properties: {
          color: '#fff1dc',
          intensity: 0.6,
          direction: [215, 50],
          'cast-shadows': true,
          'shadow-intensity': 0.35,
        },
      },
    ],
  });
}
