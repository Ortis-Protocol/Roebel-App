import { edgeBlurStops } from '../progressive-blur';

describe('edgeBlurStops', () => {
  it('returns nothing before the height is known or without a band', () => {
    expect(edgeBlurStops(0, 100, 100)).toBeNull();
    expect(edgeBlurStops(800, 0, 0)).toBeNull();
  });

  it('blurs both edges and keeps the middle sharp', () => {
    const stops = edgeBlurStops(800, 100, 200, 28)!;
    expect(stops[0]).toEqual({ fraction: 0, radius: 28 });
    expect(stops[stops.length - 1]).toEqual({ fraction: 1, radius: 28 });
    expect(stops.find((s) => s.fraction === 0.125)?.radius).toBe(0);
    expect(stops.find((s) => s.fraction === 0.75)?.radius).toBe(0);
  });

  it('stays inside what Compose accepts: 2 to 16 ascending stops, no negative radius', () => {
    for (const [h, top, bottom] of [[800, 100, 200], [800, 0, 300], [800, 120, 0], [300, 900, 900]]) {
      const stops = edgeBlurStops(h, top, bottom)!;
      expect(stops.length).toBeGreaterThanOrEqual(2);
      expect(stops.length).toBeLessThanOrEqual(16);
      stops.forEach((s, i) => {
        expect(s.radius).toBeGreaterThanOrEqual(0);
        expect(s.fraction).toBeGreaterThanOrEqual(0);
        expect(s.fraction).toBeLessThanOrEqual(1);
        if (i > 0) expect(s.fraction).toBeGreaterThanOrEqual(stops[i - 1].fraction);
      });
    }
  });
});
