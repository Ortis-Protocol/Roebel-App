import { parseTown3d, town3dScaleAtZoom, town3dStyleJSON, town3dOnPlate, town3dTapTarget } from '../map/town3d';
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
      radius: 1100,
      detailUrl: null,
      detailFromZoom: 14.8,
      credit: '',
    });
  });
});

describe('town3dStyleJSON', () => {
  it('is a globe with only ground, oceans and a shadow-casting sun', () => {
    const style = JSON.parse(town3dStyleJSON(false));
    expect(style.projection).toEqual({ name: 'globe' });
    expect(style.layers.map((l: { type: string }) => l.type)).toEqual(['background', 'fill']);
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

describe('town3dScaleAtZoom', () => {
  it('keeps the true size close up and doubles per zoom level on the globe', () => {
    expect(town3dScaleAtZoom(15)).toBe(1);
    expect(town3dScaleAtZoom(12)).toBe(1);
    expect(town3dScaleAtZoom(11)).toBe(2);
    expect(town3dScaleAtZoom(2)).toBe(1024);
  });
});

describe('town3dTapTarget', () => {
  const town = parseTown3d('{"url":"https://x/y.glb","center":[12.6075,53.3765]}')!;

  it('flies to the tapped spot on the plate', () => {
    expect(town3dTapTarget(town, 13, [12.61, 53.378])).toEqual([12.61, 53.378]);
  });

  it('flies to the middle from the globe, from beside the plate and without a position', () => {
    expect(town3dTapTarget(town, 5, [12.61, 53.378])).toEqual(town.center);
    expect(town3dTapTarget(town, 13, [12.7, 53.378])).toEqual(town.center);
    expect(town3dTapTarget(town, 13, null)).toEqual(town.center);
  });

  it('does nothing when already close', () => {
    expect(town3dTapTarget(town, 15.5, [12.61, 53.378])).toBeNull();
  });
});

describe('town3dOnPlate', () => {
  const town = parseTown3d('{"url":"https://x/y.glb","center":[12.6075,53.3765]}')!;

  it('keeps what stands on the plate and drops what lies beside it', () => {
    expect(town3dOnPlate(town, [12.61, 53.378])).toBe(true);
    expect(town3dOnPlate(town, [12.7, 53.378])).toBe(false);
    expect(town3dOnPlate(town, [12.61, 53.39])).toBe(false);
  });
});
