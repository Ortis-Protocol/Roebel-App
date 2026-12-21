import { bandColorFromPixels } from '../image-color';

function solid(r: number, g: number, b: number, size = 4): Uint8Array {
  const px = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) px.set([r, g, b, 255], i * 4);
  return px;
}

function lightness(hex: string): number {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return (Math.max(...v) + Math.min(...v)) / 2;
}

describe('bandColorFromPixels', () => {
  it('turns a warm photo into a dark warm band', () => {
    const c = bandColorFromPixels(solid(200, 120, 60), 4)!;
    expect(c).toMatch(/^#[0-9a-f]{6}$/);
    expect(lightness(c)).toBeLessThanOrEqual(0.28);
    // still warm: red channel leads
    expect(parseInt(c.slice(1, 3), 16)).toBeGreaterThan(parseInt(c.slice(5, 7), 16));
  });

  it('returns null for an all-white image (no usable colour)', () => {
    expect(bandColorFromPixels(solid(255, 255, 255), 4)).toBeNull();
  });

  it('keeps very bright photos dark enough for white text', () => {
    const c = bandColorFromPixels(solid(240, 230, 120), 4)!;
    expect(lightness(c)).toBeLessThanOrEqual(0.28);
  });
});
