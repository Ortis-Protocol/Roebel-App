import { contrastPillBottom, CONTRAST_PILL_HEIGHT, feedFabBottom } from '../contrast-pill';
import { glassBarFootprint, GLASS_PILL_TOP_GAP, standardBarFootprint } from '../glass-tab-geometry';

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
  it('is 44 pt tall', () => {
    expect(CONTRAST_PILL_HEIGHT).toBe(44);
  });
});
