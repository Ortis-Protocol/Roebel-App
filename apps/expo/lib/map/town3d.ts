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
  /**
   * Optional second model with the small parts (windows, doors), shown from
   * `detailFromZoom` on: seen from far away they flicker against the walls.
   */
  detailUrl: string | null;
  detailFromZoom: number;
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
  /** Half the plate's edge in metres (a tap inside it zooms to that spot). */
  radius: number;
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
    detailUrl: typeof value.detailUrl === 'string' && /^https:\/\//.test(value.detailUrl) ? value.detailUrl : null,
    detailFromZoom: num(value.detailFromZoom, 14.8),
    center: [center[0], center[1]],
    rotation: num(value.rotation, 0),
    scale: num(value.scale, 1),
    elevation: num(value.elevation, 0),
    zoom: num(value.zoom, 13),
    pitch: Math.min(Math.max(num(value.pitch, 55), 0), 80),
    bearing: num(value.bearing, 0),
    radius: Math.max(num(value.radius, 1100), 0),
    credit: typeof value.credit === 'string' ? value.credit : '',
  };
}

/**
 * Below this zoom the plate stops shrinking with the map: it keeps its size on
 * screen while the earth under it gets smaller, until the town stands on top of
 * a small globe.
 */
export const TOWN3D_GLOBE_FROM_ZOOM = 12;
/** How far the 3D view zooms out (the whole globe with the town on it). */
export const TOWN3D_MIN_ZOOM = 1.6;

/** One tap from further out than this flies down between the houses. */
export const TOWN3D_TAP_BELOW_ZOOM = 15;
export const TOWN3D_NEAR_ZOOM = 16.4;
export const TOWN3D_NEAR_PITCH = 62;

/**
 * Where a tap on the 3D view should fly to, or null when the camera is already
 * close. A tap on the plate goes to that spot; on the globe (where the plate is
 * drawn larger than life) or beside the plate it goes to the town's middle.
 */
export function town3dTapTarget(
  town: Town3d,
  zoom: number,
  tapped: [number, number] | null
): [number, number] | null {
  if (zoom >= TOWN3D_TAP_BELOW_ZOOM) return null;
  if (!tapped || zoom < TOWN3D_GLOBE_FROM_ZOOM) return town.center;
  return town3dOnPlate(town, tapped) ? tapped : town.center;
}

/** Whether a [lng, lat] lies on the plate. Pins beside it would hang in the sky. */
export function town3dOnPlate(town: Town3d, coordinate: readonly number[]): boolean {
  const north = (coordinate[1] - town.center[1]) * 111_320;
  const east = (coordinate[0] - town.center[0]) * 111_320 * Math.cos((town.center[1] * Math.PI) / 180);
  return Math.abs(north) <= town.radius && Math.abs(east) <= town.radius;
}

/** Model scale factor for a camera zoom: 1 when close, doubling per zoom level further out. */
export function town3dScaleAtZoom(zoom: number): number {
  return Math.pow(2, Math.max(0, TOWN3D_GLOBE_FROM_ZOOM - zoom));
}

/**
 * Style for the 3D view. Close up there is no base map and no ground at all:
 * the plate floats in the painted sky behind the map. Zooming out the earth
 * fades in under it (land colour + oceans) and becomes a globe.
 * Glyphs stay for the pin labels. Beyond the earth the map is see-through: the
 * painted sky sits behind it (MapboxMapView).
 */
export function town3dStyleJSON(isDark: boolean): string {
  // The land colour at zero opacity, so the fade does not pass through grey.
  const noGround = isDark ? 'rgba(47, 93, 58, 0)' : 'rgba(169, 213, 138, 0)';
  const land = isDark ? '#2F5D3A' : '#A9D58A';
  const water = isDark ? '#1E4E79' : '#8CCBF0';
  const clear = 'rgba(0, 0, 0, 0)';
  return JSON.stringify({
    version: 8,
    name: 'town-3d',
    glyphs: 'mapbox://fonts/mapbox/{fontstack}/{range}.pbf',
    projection: { name: 'globe' },
    sources: {
      'town-3d-earth': { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' },
    },
    layers: [
      {
        id: 'town-3d-ground',
        type: 'background',
        paint: {
          'background-color': ['interpolate', ['linear'], ['zoom'], 9, land, TOWN3D_GLOBE_FROM_ZOOM, noGround],
        },
      },
      {
        id: 'town-3d-water',
        type: 'fill',
        source: 'town-3d-earth',
        'source-layer': 'water',
        paint: {
          'fill-color': water,
          'fill-opacity': ['interpolate', ['linear'], ['zoom'], 9, 1, TOWN3D_GLOBE_FROM_ZOOM, 0],
        },
      },
    ],
    fog: {
      range: [1, 12],
      // All see-through: any haze colour is painted across the whole view
      // close up and hid the painted sky behind a flat tint.
      color: clear,
      'high-color': clear,
      'space-color': clear,
      'horizon-blend': 0,
      'star-intensity': 0,
    },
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
