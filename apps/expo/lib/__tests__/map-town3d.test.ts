import { parseTown3d, town3dStyleJSON } from '../map/town3d';
import { town3dAllowed } from '../map/town3d-gate';

jest.mock('expo-updates', () => ({ channel: null }));
jest.mock('@/lib/supabase-app-settings', () => ({}));

describe('parseTown3d', () => {
  it('is off for a missing, false or malformed setting', () => {
    expect(parseTown3d(null)).toBeNull();
    expect(parseTown3d('false')).toBeNull();
    expect(parseTown3d('{not json')).toBeNull();
    expect(parseTown3d('{"url":"https://x/y.glb"}')).toBeNull();
    expect(parseTown3d('{"url":"http://x/y.glb","center":[12.6,53.3]}')).toBeNull();
  });

  it('fills placement defaults and clamps the pitch', () => {
    const town = parseTown3d('{"url":"https://x/y.glb","center":[12.6075,53.3765],"pitch":120}');
    expect(town).toEqual({
      url: 'https://x/y.glb',
      center: [12.6075, 53.3765],
      rotation: 0,
      scale: 1,
      elevation: 0,
      zoom: 13,
      pitch: 80,
      bearing: 0,
      credit: '',
    });
  });
});

describe('town3dStyleJSON', () => {
  it('is a base-map-free style with a ground colour and a shadow-casting sun', () => {
    const style = JSON.parse(town3dStyleJSON(false));
    expect(style.layers).toHaveLength(1);
    expect(style.layers[0].type).toBe('background');
    expect(style.lights.map((l: { type: string }) => l.type)).toEqual(['ambient', 'directional']);
  });
});

describe('town3dAllowed', () => {
  it('is open in dev and on preview channels, closed on production without its switch', () => {
    expect(town3dAllowed({ dev: true, channel: null, productionFlag: false })).toBe(true);
    expect(town3dAllowed({ dev: false, channel: null, productionFlag: false })).toBe(false);
    expect(town3dAllowed({ dev: false, channel: 'preview', productionFlag: false })).toBe(true);
    expect(town3dAllowed({ dev: false, channel: 'production', productionFlag: false })).toBe(false);
    expect(town3dAllowed({ dev: false, channel: 'production', productionFlag: true })).toBe(true);
  });
});
