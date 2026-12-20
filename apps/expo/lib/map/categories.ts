/**
 * The browse categories in the map's bottom row.
 *
 * Kept as plain data, separate from the component, so the row and the sheets
 * can both read it and so slice C can attach content per category without
 * touching layout code. Icons are assigned in Supabase (`browse` rules).
 */
import type { MapFilterState } from './filters';

export type MapCategoryKey =
  | 'empfehlungen'
  | 'essen'
  | 'cafes'
  | 'bars'
  | 'ausgehen'
  | 'shops'
  | 'uebernachten';

export type MapCategory = {
  key: MapCategoryKey;
  label: string;
  /**
   * Layers to show on the map behind the category's sheet. Empfehlungen keeps
   * everything visible; the rest narrow the map to what the sheet is about.
   */
  layers?: Partial<MapFilterState>;
};

export const MAP_CATEGORIES: MapCategory[] = [
  { key: 'empfehlungen', label: 'Empfehlungen' },
  {
    key: 'essen',
    label: 'Essen',
    layers: { restaurants: true, businesses: false, events: false, orgs: false, pois: false },
  },
  {
    key: 'cafes',
    label: 'Cafés',
    layers: { restaurants: true, businesses: false, events: false, orgs: false, pois: false },
  },
  {
    key: 'bars',
    label: 'Bars',
    layers: { restaurants: true, businesses: false, events: false, orgs: false, pois: false },
  },
  {
    key: 'ausgehen',
    label: 'Ausgehen',
    layers: {
      events: true,
      allEvents: true,
      restaurants: false,
      businesses: false,
      orgs: false,
      pois: false,
    },
  },
  {
    key: 'shops',
    label: 'Shops',
    layers: { businesses: true, restaurants: false, events: false, orgs: false, pois: false },
  },
  {
    key: 'uebernachten',
    label: 'Übernachten',
    layers: { businesses: true, restaurants: false, events: false, orgs: false, pois: false },
  },
];

export function categoryByKey(key: MapCategoryKey): MapCategory | undefined {
  return MAP_CATEGORIES.find((c) => c.key === key);
}
