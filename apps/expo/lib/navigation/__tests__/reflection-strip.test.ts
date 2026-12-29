import {
  REFLECTION_ROWS,
  loopedCards,
  parseBlurhash,
  reflectionTileCards,
  reflectionTileCount,
  reflectionTileFrame,
  reflectionTilePixels,
  type HashedImage,
} from '../reflection-strip';

const LAYOUT = { start: 16, cardWidth: 240, interval: 252, cardAspect: 2 / 3 };

const solid = (r: number, g: number, b: number): HashedImage => ({
  cols: 1,
  rows: 1,
  components: new Float32Array([r, g, b]),
  aspect: 2 / 3,
});

function pixelAt(tile: ReturnType<typeof reflectionTilePixels>, x: number, y: number) {
  const at = (y * tile.width + x) * 4;
  return [...tile.pixels.slice(at, at + 4)];
}

describe('parseBlurhash', () => {
  it('reads the size and average colour of a known hash', () => {
    const image = parseBlurhash('LEHV6nWB2yk8pyo0adR*.7kCMdnj', 1.5)!;
    expect([image.cols, image.rows]).toEqual([4, 3]);
    expect(image.components[0]).toBeGreaterThan(0);
  });

  it('rejects malformed hashes', () => {
    expect(parseBlurhash('', 1)).toBeNull();
    expect(parseBlurhash('LEHV6nWB2yk8', 1)).toBeNull();
    expect(parseBlurhash('LEHV6nWB2yk8pyo0adR*.7kCMd"j', 1)).toBeNull();
  });
});

describe('tiles', () => {
  it('cover the row without gaps', () => {
    const first = reflectionTileFrame(0, LAYOUT);
    expect(reflectionTileFrame(1, LAYOUT).left).toBe(first.left + first.width);
    expect(reflectionTileCount(7)).toBe(2);
    expect(reflectionTileCount(0)).toBe(0);
  });

  it('include one neighbour on each side', () => {
    expect(reflectionTileCards(0, 20)).toEqual({ from: 0, to: 7 });
    expect(reflectionTileCards(1, 20)).toEqual({ from: 5, to: 13 });
    expect(reflectionTileCards(1, 8)).toEqual({ from: 5, to: 8 });
  });
});

describe('reflectionTilePixels', () => {
  it('shows each card in its own colour and fades to clear', () => {
    const tile = reflectionTilePixels(0, [solid(1, 0, 0), solid(0, 0, 1)], LAYOUT);
    const [r, , b, a] = pixelAt(tile, 12, 0);
    expect(r).toBeGreaterThan(200);
    expect(b).toBeLessThan(40);
    expect(a).toBe(255);
    expect(pixelAt(tile, 48, 0)[2]).toBeGreaterThan(200);
    expect(pixelAt(tile, 12, REFLECTION_ROWS - 1)[3]).toBe(0);
  });

  it('leaves cards without a picture clear', () => {
    const tile = reflectionTilePixels(0, [null, solid(0, 1, 0)], LAYOUT);
    expect(pixelAt(tile, 12, 0)[3]).toBe(0);
    expect(pixelAt(tile, 48, 0)[3]).toBe(255);
  });

  it('meets the next tile in nearly the same colour', () => {
    const images = Array.from({ length: 12 }, (_, i) => (i === 5 ? solid(1, 0, 0) : solid(0, 0, 1)));
    const left = reflectionTilePixels(0, images, LAYOUT);
    const right = reflectionTilePixels(1, images, LAYOUT);
    const a = pixelAt(left, left.width - 1, 0);
    const b = pixelAt(right, 0, 0);
    // One 8 pt step of a blend that runs over 32 pt.
    a.forEach((v, i) => expect(Math.abs(v - b[i])).toBeLessThan(90));
  });
});

describe('loopedCards', () => {
  it('adds one card before and two after', () => {
    expect(loopedCards(['a', 'b', 'c'])).toEqual(['c', 'a', 'b', 'c', 'a', 'b']);
    expect(loopedCards(['a'])).toEqual(['a']);
  });
});
