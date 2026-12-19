/**
 * 0–1 loudness for the voice glow from the recorder's level in dB. The recorder reports peaks, about
 * three times the average level the glow is tuned to (which it multiplies by 15.5). Without a level
 * the glow stays at a calm middle.
 */
export function voiceLevel(db: number | null | undefined): number {
  if (typeof db !== 'number' || !Number.isFinite(db)) return 0.2;
  return Math.min(1, (10 ** (db / 20) / 3) * 15.5);
}
