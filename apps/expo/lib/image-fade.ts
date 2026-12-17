import type { ImageTransition } from 'expo-image';

/** Fade-in for expo-image that only runs on a first download: cached images appear at once. */
export function imageFade(duration: number): ImageTransition {
  return { duration, skipOnCacheHit: 'all' };
}
