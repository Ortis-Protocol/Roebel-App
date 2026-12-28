/** Largest blur radius, in dp, at the very edge. Compose caps a gradient radius at 150 px. */
export const EDGE_BLUR_RADIUS = 28;

export type BlurStop = { fraction: number; radius: number };

/**
 * Stops for a vertical blur gradient: full radius at each edge, easing out to
 * sharp at the inner end of its band. Returns null when there is nothing to blur.
 */
export function edgeBlurStops(height: number, top: number, bottom: number, radius = EDGE_BLUR_RADIUS): BlurStop[] | null {
  if (!(height > 0) || radius <= 0) return null;
  // The two bands never meet: the middle of the content always stays sharp.
  const limit = height * 0.45;
  const topBand = Math.min(Math.max(top, 0), limit) / height;
  const bottomBand = Math.min(Math.max(bottom, 0), limit) / height;
  if (topBand === 0 && bottomBand === 0) return null;

  const stops: BlurStop[] = [];
  if (topBand > 0) {
    stops.push(
      { fraction: 0, radius },
      { fraction: topBand * 0.45, radius: radius * 0.4 },
      { fraction: topBand * 0.8, radius: radius * 0.08 },
      { fraction: topBand, radius: 0 }
    );
  } else {
    stops.push({ fraction: 0, radius: 0 });
  }
  if (bottomBand > 0) {
    stops.push(
      { fraction: 1 - bottomBand, radius: 0 },
      { fraction: 1 - bottomBand * 0.8, radius: radius * 0.08 },
      { fraction: 1 - bottomBand * 0.45, radius: radius * 0.4 },
      { fraction: 1, radius }
    );
  } else {
    stops.push({ fraction: 1, radius: 0 });
  }
  return stops;
}
