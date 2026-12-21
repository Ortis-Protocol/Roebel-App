import React, { useCallback, useEffect, useRef } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView, type LayoutChangeEvent } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, Easing } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';

/** Categories that swap the content below in place. Every other tab opens its own page. */
export type ExploreMode = 'alles' | 'events';

type CategoryTab = {
  key: string;
  label: string;
  image: number;
  /** Shown in place on Erkunden … */
  mode?: ExploreMode;
  /** … or opens this page. */
  route?: string;
};

const TABS: CategoryTab[] = [
  { key: 'alles', label: 'Alles', mode: 'alles', image: require('@/assets/illustration/collections/alles.png') },
  { key: 'events', label: 'Events', mode: 'events', image: require('@/assets/illustration/collections/events.png') },
  { key: 'news', label: 'News', route: '/news', image: require('@/assets/illustration/collections/neuigkeiten.png') },
  { key: 'restaurants', label: 'Gastro', route: '/restaurant', image: require('@/assets/illustration/collections/gastronomie.png') },
  { key: 'movies', label: 'Kino', route: '/movies', image: require('@/assets/illustration/collections/kino.png') },
  { key: 'businesses', label: 'Shops', route: '/businesses', image: require('@/assets/illustration/collections/unternehmen.png') },
  { key: 'deals', label: 'Angebote', route: '/deals', image: require('@/assets/illustration/collections/angebote.png') },
  { key: 'marketplace', label: 'Marktplatz', route: '/marketplace', image: require('@/assets/illustration/collections/marktplatz.png') },
];

const SLIDE = { duration: 260, easing: Easing.out(Easing.cubic) };

type Props = {
  mode?: ExploreMode;
  onModeChange?: (mode: ExploreMode) => void;
};

/**
 * Erkunden categories as a tab row: illustration over label, a dark underline
 * under the active tab that slides to the next one, a hairline under the row.
 * "Alles" and "Events" change the page in place; the rest open their pages.
 */
export default function ExploreCategoryTabs({ mode = 'alles', onModeChange }: Props) {
  const router = useRouter();
  const { colors } = useTheme();
  const layouts = useRef<Record<string, { x: number; width: number }>>({});
  const scrollRef = useRef<ScrollView>(null);
  const indicatorX = useSharedValue(0);
  const indicatorW = useSharedValue(0);

  const moveIndicator = useCallback(
    (key: string, animate: boolean) => {
      const l = layouts.current[key];
      if (!l) return;
      indicatorX.value = animate ? withTiming(l.x, SLIDE) : l.x;
      indicatorW.value = animate ? withTiming(l.width, SLIDE) : l.width;
    },
    [indicatorX, indicatorW]
  );

  useEffect(() => {
    moveIndicator(mode, true);
    const l = layouts.current[mode];
    if (l) scrollRef.current?.scrollTo({ x: Math.max(0, l.x - 32), animated: true });
  }, [mode, moveIndicator]);

  const onTabLayout = (key: string) => (e: LayoutChangeEvent) => {
    const { x, width } = e.nativeEvent.layout;
    layouts.current[key] = { x, width };
    if (key === mode) moveIndicator(key, false);
  };

  const indicatorStyle = useAnimatedStyle(() => ({
    width: indicatorW.value,
    transform: [{ translateX: indicatorX.value }],
  }));

  const onPress = (tab: CategoryTab) => {
    if (tab.mode) {
      if (tab.mode !== mode) Haptics.selectionAsync().catch(() => {});
      onModeChange?.(tab.mode);
    } else if (tab.route) {
      router.push(tab.route as never);
    }
  };

  return (
    <View style={[styles.container, { borderBottomColor: colors.border }]}>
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
              accessibilityRole={tab.mode ? 'tab' : 'button'}
              accessibilityState={tab.mode ? { selected: active } : undefined}
              accessibilityLabel={tab.label}
            >
              <Image source={tab.image} style={styles.icon} contentFit="contain" transition={0} />
              <Text
                style={[
                  styles.label,
                  active
                    ? { color: colors.textPrimary, fontFamily: fontFamily.semiBold }
                    : { color: colors.textSecondary },
                ]}
                numberOfLines={1}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
        <Animated.View style={[styles.indicator, { backgroundColor: colors.textPrimary }, indicatorStyle]} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    // The hero carousel's ambient wash bleeds upward past its own box; the
    // tabs must stay on top of it (Max 2026-09-22). zIndex only: elevation
    // would draw an Android drop shadow (Ortis rule: no shadows).
    zIndex: 2,
  },
  listContent: {
    paddingHorizontal: 10,
    gap: 6,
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
  indicator: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    height: 2.5,
    borderRadius: 2,
  },
});
