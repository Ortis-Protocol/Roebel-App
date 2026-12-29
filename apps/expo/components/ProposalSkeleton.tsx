import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Bone } from '@/components/skeleton/Skeleton';
import { useTheme } from '@/context/ThemeContext';

export default function ProposalSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      {/* Status badge */}
      <Bone style={styles.badgeSkeleton} />

      {/* Title - 2 lines */}
      <Bone style={styles.titleLine1} />
      <Bone style={styles.titleLine2} />

      {/* Metadata row (proposer + date) */}
      <Bone style={styles.metadataSkeleton} />

      {/* Vote progress bar */}
      <Bone style={styles.progressBarSkeleton} />

      {/* Vote percentages */}
      <View style={styles.percentageRow}>
        <Bone style={styles.percentageSkeleton} />
        <Bone style={styles.percentageSkeleton} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  badgeSkeleton: {
    width: 100,
    height: 24,
    borderRadius: 12,
    marginBottom: 12,
  },
  titleLine1: {
    width: '100%',
    height: 20,
    borderRadius: 4,
    marginBottom: 8,
  },
  titleLine2: {
    width: '75%',
    height: 20,
    borderRadius: 4,
    marginBottom: 16,
  },
  metadataSkeleton: {
    width: 200,
    height: 14,
    borderRadius: 4,
    marginBottom: 16,
  },
  progressBarSkeleton: {
    width: '100%',
    height: 8,
    borderRadius: 4,
    marginBottom: 12,
  },
  percentageRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  percentageSkeleton: {
    width: 80,
    height: 14,
    borderRadius: 4,
  },
});
