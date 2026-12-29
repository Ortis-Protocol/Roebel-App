import { contrastPillBottom, CONTRAST_PILL_HEIGHT, feedFabBottom, pillTuckDistance } from '../contrast-pill';
import { glassBarFootprint, GLASS_PILL_COMPACT_HEIGHT, GLASS_PILL_TOP_GAP, glassPillBottomGap, standardBarFootprint } from '../glass-tab-geometry';

describe('contrast pill placement', () => {
  it('floats 12 pt above the visible glass bar on home-indicator phones', () => {
    expect(contrastPillBottom(34)).toBe(glassBarFootprint(34) - GLASS_PILL_TOP_GAP + 12);
  });
  it('floats 12 pt above the visible glass bar without a home indicator', () => {
    expect(contrastPillBottom(0)).toBe(glassBarFootprint(0) - GLASS_PILL_TOP_GAP + 12);
  });
  it('puts the compose button 12 pt above either bar', () => {
    expect(feedFabBottom('glass', 24)).toBe(contrastPillBottom(24));
    expect(feedFabBottom('standard', 24)).toBe(standardBarFootprint(24) + 12);
  });
  it('tucks completely behind the small glass bar, also from above the mini player', () => {
    for (const inset of [0, 24, 34]) {
      for (const bottom of [contrastPillBottom(inset), contrastPillBottom(inset) + 64]) {
        const end = bottom - pillTuckDistance('glass', inset, bottom);
        expect(end).toBeGreaterThanOrEqual(glassPillBottomGap(inset));
        expect(end + CONTRAST_PILL_HEIGHT).toBeLessThanOrEqual(glassPillBottomGap(inset) + GLASS_PILL_COMPACT_HEIGHT);
      }
    }
  });
  it('leaves the screen where no bar stays', () => {
    expect(pillTuckDistance('standard', 24, 90)).toBeGreaterThan(90 + CONTRAST_PILL_HEIGHT);
    expect(pillTuckDistance('glass', 24, 40, true)).toBeGreaterThan(40 + CONTRAST_PILL_HEIGHT);
  });
  it('is 44 pt tall', () => {
    expect(CONTRAST_PILL_HEIGHT).toBe(44);
  });
});
