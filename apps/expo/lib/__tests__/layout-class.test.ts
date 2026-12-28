import { layoutClassFor, navRailFootprint, usesNavRail, NAV_RAIL_WIDTH } from '../layout/layout-class';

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
