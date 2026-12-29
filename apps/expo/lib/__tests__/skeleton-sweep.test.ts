import { SWEEP_BAND, sweepOffset } from '../skeleton-sweep';

const W = 412;
const H = 915;

describe('skeleton sweep', () => {
  it('lights bones on one row in step', () => {
    const left = sweepOffset(0.4, 16, 300, W, H) + 16;
    const right = sweepOffset(0.4, 240, 300, W, H) + 240;
    expect(left).toBeCloseTo(right);
  });

  it('is out of sight at both ends of the cycle, everywhere on the screen', () => {
    for (const y of [0, H / 2, H]) {
      expect(sweepOffset(0, 0, y, W, H) + SWEEP_BAND).toBeLessThan(0);
      expect(sweepOffset(1, 0, y, W, H)).toBeGreaterThanOrEqual(W);
    }
  });

  it('reaches lower bones later', () => {
    expect(sweepOffset(0.4, 0, 800, W, H)).toBeLessThan(sweepOffset(0.4, 0, 100, W, H));
  });
});
