/**
 * Centres a page in a column of at most `maxWidth` on a wide window (an unfolded Fold, a tablet)
 * and tells the content its real width (ContentFrame), so card widths, paging and grids inside
 * are computed from the column, not from the window.
 *
 * Used as the `screenLayout` of the root stack and of the tab shell (lib/layout/page-width decides
 * the width per route). On a phone the cap is wider than the window, so nothing changes; the
 * tree keeps the same shape at every width, so a fold / unfold never remounts a screen.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { ContentFrame, useContentDimensions } from '@/lib/layout/useLayoutClass';

export default function PageFrame({ maxWidth, children }: { maxWidth: number | null; children: React.ReactNode }) {
  const { width: available } = useContentDimensions();
  const width = maxWidth === null ? available : Math.min(available, maxWidth);
  return (
    <View style={styles.row}>
      <View style={[styles.column, maxWidth !== null && { maxWidth: width }]}>
        <ContentFrame width={width}>{children}</ContentFrame>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row', justifyContent: 'center' },
  column: { flex: 1 },
});
