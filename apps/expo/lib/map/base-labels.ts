/**
 * The Mapbox base map draws its own labels for shops, restaurants and other
 * places (layer `poi-label`, data from OpenStreetMap). A place that also has a
 * pin of ours would appear twice, so this builds a filter for that layer that
 * leaves out every label belonging to one of the drawn pins.
 *
 * A label belongs to a pin when it is close by AND carries the pin's name. The
 * name alone would hide a namesake in the next town; the position alone would
 * hide the neighbours.
 */
import type { MapGeoJSON } from './geojson';

/** Id of the place label layer in the Mapbox outdoors and dark styles. */
export const BASE_LABEL_LAYER_ID = 'poi-label';

/** Our geocoded address and the mapped building can be a few houses apart. */
export const SAME_PLACE_METERS = 200;

/** Shorter names ("APP") must match a label completely, not just occur in it. */
const MIN_CONTAINED_LENGTH = 6;

/** Words that name a kind of place, not a place; same rule as short names. */
const GENERIC_NAMES = new Set([
  'apotheke', 'bäckerei', 'bistro', 'fleischerei', 'friseur', 'gaststätte', 'grundschule',
  'imbiss', 'parkplatz', 'pension', 'restaurant', 'supermarkt', 'tankstelle', 'tourist-info',
]);

const LEGAL_FORM = /\s+(?:gmbh(?:\s*&\s*co\.?\s*kg)?|ohg|kg|ug(?:\s*\(haftungsbeschränkt\))?|e\.\s?k\.|e\.\s?v\.)$/;
const LEADING_KIND = /^(?:gaststätte|restaurant|hotel|pension|café|cafe)\s+/;
const LEADING_OWNER = /^\S+['’]s\s+/;

/** Lower-case spellings under which the base map may know a place. */
export function labelSpellings(name: string): string[] {
  const clean = (value: string) =>
    value.trim().toLowerCase().replace(/\s+/g, ' ').replace(LEGAL_FORM, '');
  const full = clean(name);
  // "MüritzTherme" is "Müritz Therme" on the base map, "Müritz Terrasse" is "Müritzterrasse".
  const spaced = clean(name.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2'));
  const spellings = [
    full,
    spaced,
    full.replace(/ /g, ''),
    full.replace(LEADING_KIND, ''),
    full.replace(LEADING_OWNER, ''),
  ];
  return Array.from(new Set(spellings)).filter(Boolean);
}

/** Which labels the base style itself shows per zoom; mirrors outdoors-v11 and dark-v10. */
function styleFilter(isDark: boolean): unknown[] {
  if (isDark) return ['<=', ['get', 'filterrank'], 1];
  return [
    '<=',
    ['get', 'filterrank'],
    [
      '+',
      ['step', ['zoom'], 0, 16, 1, 17, 2],
      [
        'match',
        ['get', 'class'],
        ['food_and_drink_stores', 'historic', 'landmark', 'medical', 'motorist'],
        3,
        ['park_like', 'sport_and_leisure', 'visitor_amenities'],
        4,
        2,
      ],
    ],
  ];
}

/** Filter for the base map's place labels: everything the style shows, minus our pins. */
export function baseLabelFilter(geojson: MapGeoJSON, isDark: boolean): unknown[] {
  // Nameless labels (car parks, benches) must survive, hence the fallback.
  const label = ['downcase', ['coalesce', ['get', 'name'], '']];
  const taken = geojson.features
    // An event's title is not the name of a place.
    .filter((f) => f.properties.entityType !== 'event')
    .map((f) => [
      'all',
      [
        'any',
        ...labelSpellings(f.properties.title).map((spelling) =>
          spelling.length < MIN_CONTAINED_LENGTH || GENERIC_NAMES.has(spelling)
            ? ['==', label, spelling]
            : ['in', spelling, label]
        ),
      ],
      [
        '<',
        ['distance', { type: 'Point', coordinates: f.geometry.coordinates }],
        SAME_PLACE_METERS,
      ],
    ]);
  const base = styleFilter(isDark);
  return taken.length ? ['all', base, ['!', ['any', ...taken]]] : base;
}
