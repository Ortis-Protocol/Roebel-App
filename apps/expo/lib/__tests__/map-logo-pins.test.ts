import { collectLogoPins, logoPinUrl, withLogoPins } from '@/lib/map/logo-pins';
import { buildOrgIndex } from '@/lib/map/org-lookup';

const at = { latitude: 53.37, longitude: 12.6 };
const orgs = [
  { id: 'o1', name: 'Segelverein', avatar_url: 'https://x/o1.png', ...at },
  { id: 'o2', name: 'KABIMA Inhaber', avatar_url: 'https://x/o2.png', latitude: null, longitude: null },
] as any[];
const restaurants = [
  { id: 'r1', name: 'Seeblick', logo_url: 'https://x/r1.png', cover_image_url: 'https://x/cover.jpg', ...at },
  { id: 'r2', name: 'Nur Foto', logo_url: null, cover_image_url: 'https://x/cover.jpg', ...at },
] as any[];
const businesses = [{ id: 'b1', name: 'KABIMA', logo_url: null, ...at }] as any[];
const pins = collectLogoPins(restaurants, businesses, orgs, buildOrgIndex(orgs, restaurants, businesses));

describe('logo pins', () => {
  it('takes the own logo, else the org avatar, never the cover photo', () => {
    expect(pins.get('restaurant-r1')).toBe(logoPinUrl('https://x/r1.png'));
    expect(pins.get('business-b1')).toBe(logoPinUrl('https://x/o2.png'));
    expect(pins.get('org-o1')).toBe(logoPinUrl('https://x/o1.png'));
    expect(pins.has('restaurant-r2')).toBe(false);
    expect(pins.has('org-o2')).toBe(false);
  });

  it('shows a logo only once it loads', () => {
    expect(withLogoPins(undefined, pins, new Set()).size).toBe(0);
    const url = pins.get('restaurant-r1')!;
    expect([...withLogoPins(undefined, pins, new Set([url]))]).toEqual([
      ['restaurant-r1', { emoji: null, image_url: url }],
    ]);
  });

  it('never overrides what an admin set', () => {
    const icons = new Map([
      ['restaurant-r1', { emoji: null, image_url: 'https://x/admin.png' }],
      ['org-o1', { emoji: '⛵', image_url: null }],
    ]);
    const merged = withLogoPins(icons, pins, new Set(pins.values()));
    expect(merged.get('restaurant-r1')!.image_url).toBe('https://x/admin.png');
    expect(merged.get('org-o1')!.image_url).toBeNull();
  });
});
