import * as art from '../../components/navigation/tab-icon-art';
import { iconPartPose } from '../navigation/tab-icon-pose';

const icons = Object.entries(art) as [string, art.IconArt][];
const motions = icons.flatMap(([name, a]) => a.parts.flatMap((p) => (p.motion ? [{ name, motion: p.motion }] : [])));

describe('tab icon motion', () => {
  it('moves at least one part of every icon', () => {
    for (const [, a] of icons) expect(a.parts.some((p) => p.motion)).toBe(true);
  });

  it('starts and ends every part at rest', () => {
    for (const { motion } of motions) {
      for (const progress of [0, 1]) {
        const pose = iconPartPose(motion, progress);
        expect(pose.x).toBeCloseTo(0);
        expect(pose.y).toBeCloseTo(0);
        expect(pose.scaleX).toBeCloseTo(1);
        expect(pose.scaleY).toBeCloseTo(1);
        // At the start a turn sits on a symmetry of its shape.
        expect(pose.rotate).toBeCloseTo(progress === 0 ? -(motion.turn ?? 0) : 0);
      }
    }
  });

  it('keeps every part inside the timeline', () => {
    for (const { motion } of motions) {
      expect(motion.from).toBeGreaterThanOrEqual(0);
      expect(motion.to).toBeLessThanOrEqual(1);
      expect(motion.to).toBeGreaterThan(motion.from);
    }
  });
});
