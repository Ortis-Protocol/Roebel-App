import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '@/context/ThemeContext';
import { SearchIcon } from '@/components/Icons';
import AnimatedSearchPlaceholder from '@/components/AnimatedSearchPlaceholder';

type Props = {
  onPress: () => void;
  /** The button right of the pill. Without it the pill takes the full width. */
  onFilterPress?: () => void;
  filterLabel?: string;
};

export const EXPLORE_SEARCH_BAR_HEIGHT = 52;

/** Three lines getting shorter: the "filter" glyph next to the search pill. */
function FilterGlyph({ color }: { color: string }) {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
      <Path d="M3.5 6.5h17M6.5 12h11M10 17.5h4" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

/**
 * Erkunden search: a rounded pill with a hairline border (no shadow, Ortis rule)
 * and an optional filter button beside it. The pill only opens the search modal.
 */
export default function ExploreSearchBar({ onPress, onFilterPress, filterLabel = 'Filter' }: Props) {
  const { colors } = useTheme();

  return (
    <View style={styles.row}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.pill,
          { backgroundColor: colors.background, borderColor: colors.border },
          pressed && styles.pressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel="Suche öffnen"
      >
        <View style={styles.iconWrapper}>
          <SearchIcon width={20} height={20} color={colors.textSecondary} />
        </View>
        <AnimatedSearchPlaceholder fontSize={16} />
      </Pressable>

      {onFilterPress ? (
        <Pressable
          onPress={onFilterPress}
          hitSlop={8}
          style={({ pressed }) => [styles.filter, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={filterLabel}
        >
          <FilterGlyph color={colors.textPrimary} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 12,
    gap: 8,
  },
  pill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: EXPLORE_SEARCH_BAR_HEIGHT,
    paddingHorizontal: 18,
    borderRadius: EXPLORE_SEARCH_BAR_HEIGHT / 2,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  pressed: {
    opacity: 0.7,
  },
  iconWrapper: {
    marginRight: 10,
  },
  filter: {
    width: 40,
    height: EXPLORE_SEARCH_BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
