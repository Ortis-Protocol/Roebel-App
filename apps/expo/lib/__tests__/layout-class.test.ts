import { fitHeight, isShortWindow, layoutClassFor, navRailFootprint, usesNavRail, NAV_RAIL_WIDTH } from '../layout/layout-class';

describe('layout class', () => {
  it('keeps phones, a folded Fold and a Flip cover screen compact', () => {
    for (const w of [300, 360, 412, 599]) {
      expect(layoutClassFor(w)).toBe('compact');
      expect(usesNavRail(w)).toBe(false);
      expect(navRailFootprint(w, 0)).toBe(0);
    }
  });

  it('switches to the rail from 600 dp', () => {
    expect(layoutClassFor(600)).toBe('medium');
    expect(layoutClassFor(839)).toBe('medium');
    expect(layoutClassFor(840)).toBe('expanded');
    expect(usesNavRail(600)).toBe(true);
  });

  it('adds the left safe-area inset to the rail footprint', () => {
    expect(navRailFootprint(700, 0)).toBe(NAV_RAIL_WIDTH);
    expect(navRailFootprint(900, 24)).toBe(NAV_RAIL_WIDTH + 24);
  });
});

describe('short windows', () => {
  it('never treats a phone in portrait as short', () => {
    for (const h of [568, 640, 800, 915]) {
      expect(isShortWindow(h)).toBe(false);
      expect(fitHeight(500, h)).toBe(500);
    }
  });

  it('shrinks tall blocks on a Flip cover screen', () => {
    expect(isShortWindow(380)).toBe(true);
    expect(fitHeight(500, 380)).toBe(228);
    expect(fitHeight(520, 400, 0.7)).toBe(280);
  });

  it('leaves small blocks alone and keeps a floor', () => {
    expect(fitHeight(120, 380)).toBe(120);
    expect(fitHeight(500, 200)).toBe(160);
  });
});
