import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Skeleton } from '@/components/SkeletonLoader';

export default function ConversationRowSkeleton() {
  return (
    <View style={styles.row}>
      <Skeleton width={56} height={56} borderRadius={20} />
      <View style={styles.body}>
        <View style={styles.topRow}>
          <Skeleton width="50%" height={15} borderRadius={4} />
          <Skeleton width={36} height={12} borderRadius={4} />
        </View>
        <Skeleton width="78%" height={13} borderRadius={4} style={{ marginTop: 8 }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
    gap: 15,
  },
  body: {
    flex: 1,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
});
