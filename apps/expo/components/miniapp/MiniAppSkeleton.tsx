/**
 * Skeleton placeholders for the Mini App store while `fetchLiveMiniApps()` is
 * in flight. Mirrors the real layout — featured hero + two row sections — so
 * the shell doesn't jump when content arrives. All bones share the
 * app's one skeleton light.
 */
import { useContentDimensions } from '@/lib/layout/useLayoutClass';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Bone } from '@/components/skeleton/Skeleton';

const HERO_RATIO = 0.7;
const HERO_RADIUS = 24;

/** One placeholder row: squircle icon + two text lines + pill button. */
function SkeletonRow() {
  return (
    <View style={styles.row}>
      <Bone style={styles.rowIcon} />
      <View style={styles.rowBody}>
        <Bone style={styles.lineName} />
        <Bone style={styles.lineDesc} />
      </View>
      <Bone style={styles.rowPill} />
    </View>
  );
}

export default function MiniAppStoreSkeleton() {
  const { width } = useContentDimensions();
  const heroW = width - 32;

  return (
    <View style={styles.container}>
      {/* Featured hero */}
      <Bone
        style={[styles.hero, { width: heroW, height: Math.round(heroW * HERO_RATIO) }]}
      />

      {/* Top-Apps */}
      <View style={styles.section}>
        <Bone style={styles.sectionTitle} />
        {[0, 1, 2].map((i) => (
          <SkeletonRow key={`top-${i}`} />
        ))}
      </View>

      {/* Neu & bemerkenswert */}
      <View style={styles.section}>
        <Bone style={styles.sectionTitle} />
        {[0, 1, 2].map((i) => (
          <SkeletonRow key={`new-${i}`} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingTop: 4 },
  hero: {
    marginHorizontal: 16,
    borderRadius: HERO_RADIUS,
  },
  section: { marginTop: 28 },
  sectionTitle: {
    marginHorizontal: 16,
    marginBottom: 12,
    width: 130,
    height: 20,
    borderRadius: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 16,
    gap: 14,
  },
  rowIcon: {
    width: 56,
    height: 56,
    borderRadius: 14,
  },
  rowBody: { flex: 1 },
  lineName: {
    width: '55%',
    height: 14,
    borderRadius: 5,
  },
  lineDesc: {
    marginTop: 8,
    width: '38%',
    height: 11,
    borderRadius: 5,
  },
  rowPill: {
    width: 64,
    height: 34,
    borderRadius: 17,
  },
});
