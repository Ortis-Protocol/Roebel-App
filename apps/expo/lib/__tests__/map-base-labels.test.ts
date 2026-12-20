import { baseLabelFilter, labelSpellings } from '@/lib/map/base-labels';
import type { MapGeoJSON } from '@/lib/map/geojson';

const pins = (...items: [title: string, entityType: string][]): MapGeoJSON =>
  ({
    type: 'FeatureCollection',
    features: items.map(([title, entityType]) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [12.6, 53.37] },
      properties: { title, entityType },
    })),
  }) as unknown as MapGeoJSON;

describe('labelSpellings', () => {
  it.each([
    ['Bistro zur Waage', 'bistro zur waage'],
    ['Optik Wolter GmbH & Co. KG', 'optik wolter'],
    ['MüritzTherme', 'müritz therme'],
    ['Müritz Terrasse', 'müritzterrasse'],
    ['Gaststätte Regattahaus', 'regattahaus'],
    ["Kathi's Tortenbar", 'tortenbar'],
  ])('%s is found as "%s"', (name, spelling) => {
    expect(labelSpellings(name)).toContain(spelling);
  });
});

describe('baseLabelFilter', () => {
  it('keeps the plain style filter when no place is drawn', () => {
    expect(baseLabelFilter(pins(['Stadtfest', 'event']), true)).toEqual([
      '<=',
      ['get', 'filterrank'],
      1,
    ]);
  });

  it('lets a generic name match only a label of exactly that name', () => {
    const filter = JSON.stringify(baseLabelFilter(pins(['Bistro', 'business']), false));
    expect(filter).toContain('"bistro"]');
    expect(filter).not.toContain('["in","bistro"');
  });
});
