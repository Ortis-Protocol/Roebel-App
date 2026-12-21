import React, { useEffect, useRef } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView, type LayoutChangeEvent } from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import type { ExploreListMode } from '@/components/explore/ExploreCategoryLists';

/** Every category swaps the content below the tabs in place. */
export type ExploreMode = 'alles' | 'events' | ExploreListMode;

type CategoryTab = {
  key: string;
  label: string;
  image: number;
  mode: ExploreMode;
};

const TABS: CategoryTab[] = [
  { key: 'alles', label: 'Alles', mode: 'alles', image: require('@/assets/illustration/collections/alles.png') },
  { key: 'events', label: 'Events', mode: 'events', image: require('@/assets/illustration/collections/events.png') },
  { key: 'news', label: 'News', mode: 'news', image: require('@/assets/illustration/collections/neuigkeiten.png') },
  { key: 'restaurants', label: 'Gastro', mode: 'restaurants', image: require('@/assets/illustration/collections/gastronomie.png') },
  { key: 'movies', label: 'Kino', mode: 'movies', image: require('@/assets/illustration/collections/kino.png') },
  { key: 'businesses', label: 'Shops', mode: 'businesses', image: require('@/assets/illustration/collections/unternehmen.png') },
  { key: 'deals', label: 'Angebote', mode: 'deals', image: require('@/assets/illustration/collections/angebote.png') },
  { key: 'marketplace', label: 'Marktplatz', mode: 'marketplace', image: require('@/assets/illustration/collections/marktplatz.png') },
];

type Props = {
  mode?: ExploreMode;
  onModeChange?: (mode: ExploreMode) => void;
};

/**
 * Erkunden categories as a tab row: illustration over label, the active one in
 * semibold, no underline or border (Max 12-22). Scrolls with the page.
 * Every tab changes the content below in place (one page, other components).
 */
export default function ExploreCategoryTabs({ mode = 'alles', onModeChange }: Props) {
  const { colors } = useTheme();
  const layouts = useRef<Record<string, { x: number; width: number }>>({});
  const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  // Keep the active tab in view when it is chosen near the row's edge.
  useEffect(() => {
    const l = layouts.current[mode];
    if (l) scrollRef.current?.scrollTo({ x: Math.max(0, l.x - 32), animated: true });
  }, [mode]);

  const onTabLayout = (key: string) => (e: LayoutChangeEvent) => {
    const { x, width } = e.nativeEvent.layout;
    layouts.current[key] = { x, width };
  };

  const onPress = (tab: CategoryTab) => {
    if (tab.mode !== mode) Haptics.selectionAsync().catch(() => {});
    onModeChange?.(tab.mode);
  };

  return (
    <View style={styles.container}>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
      >
        {TABS.map((tab) => {
          const active = tab.mode === mode;
          return (
            <Pressable
              key={tab.key}
              onLayout={onTabLayout(tab.key)}
              onPress={() => onPress(tab)}
              style={({ pressed }) => [styles.tab, pressed && styles.tabPressed]}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={tab.label}
            >
              <Image source={tab.image} style={styles.icon} contentFit="contain" transition={0} />
              <Text
                style={[
                  styles.label,
                  active
                    ? { color: colors.textPrimary, fontFamily: fontFamily.semiBold }
                    : { color: colors.textSecondary, fontFamily: fontFamily.regular },
                ]}
                numberOfLines={1}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    // The hero carousel's ambient wash bleeds upward past its own box; the
    // tabs must stay on top of it (Max 2026-09-22). zIndex only: elevation
    // would draw an Android drop shadow (Ortis rule: no shadows).
    zIndex: 2,
  },
  listContent: {
    paddingHorizontal: 10,
    gap: 16,
  },
  tab: {
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingTop: 4,
    paddingBottom: 14,
    minWidth: 60,
  },
  tabPressed: {
    opacity: 0.6,
  },
  icon: {
    width: 36,
    height: 36,
    marginBottom: 6,
  },
  label: {
    fontSize: 11.5,
    lineHeight: 14,
    fontFamily: fontFamily.medium,
  },
});
