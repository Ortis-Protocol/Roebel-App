/**
 * Navigation rail: the main sections down the left edge of a wide window (an unfolded Fold, a
 * tablet — from 600 dp, see lib/layout/layout-class). It replaces the bottom bar there: one rail,
 * mounted once in the tab layout, instead of one bar per section.
 *
 * Icons with labels, centred vertically (the thumbs of two hands holding a Fold rest there). The
 * selected section sits in a stadium highlight that slides between the items on the UI thread;
 * position and optimistic selection are the same shared store the bottom bars use
 * (lib/navigation/tab-selection), so folding the phone mid-switch keeps one consistent state.
 *
 * Flat, like the rest of Ortis: page background, a hairline to the content, no shadow.
 */
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, useReducedMotion } from 'react-native-reanimated';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import { NAV_RAIL_WIDTH } from '@/lib/layout/layout-class';
import { tabForPath, type MainTab } from '@/lib/navigation/goToTab';
import { highlightIndex, moveHighlight } from '@/lib/navigation/tab-selection';
import { emitTabRetap } from '@/lib/navigation/tab-retap';
import { useNavModel } from '@/lib/navigation/useNavModel';

const ITEM_HEIGHT = 68;
const ICON_SIZE = 24;
const HIGHLIGHT_WIDTH = 56;
const HIGHLIGHT_HEIGHT = 32;
const ITEM_TOP_PAD = 8;

export default function NavRail({ fallbackTab }: { fallbackTab: MainTab }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const pathname = usePathname();
  // Under a detail page the pathname is not a section (and the rail is covered): keep the section
  // the page was opened from, so the highlight is still there on the way back.
  const onScreen = tabForPath(pathname);
  const [lastTab, setLastTab] = useState<MainTab>(onScreen ?? fallbackTab);
  if (onScreen && onScreen !== lastTab) setLastTab(onScreen);
  const activeTab = onScreen ?? lastTab;
  const { tabs, shownTab, dots, dotColor, press } = useNavModel(activeTab, emitTabRetap);

  const activeIndex = tabs.findIndex((t) => t.key === shownTab);
  // Selections that did not come from a press here (Android Back, deep links, a fold mid-switch).
  useEffect(() => {
    if (activeIndex >= 0) moveHighlight(activeIndex, !reduceMotion);
  }, [activeIndex, reduceMotion]);

  const highlightStyle = useAnimatedStyle(() => {
    'worklet';
    const i = highlightIndex.value;
    return {
      opacity: i < 0 ? 0 : 1,
      transform: [{ translateY: Math.max(0, i) * ITEM_HEIGHT }],
    };
  });

  const handlePress = (key: MainTab, index: number) => {
    // UI thread first: the slide runs while JS renders the next screen.
    moveHighlight(index, !reduceMotion);
    press(key);
  };

  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.rail,
        {
          width: NAV_RAIL_WIDTH + insets.left,
          paddingLeft: insets.left,
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
          backgroundColor: colors.background,
          borderRightColor: colors.border,
        },
      ]}
    >
      <View>
        <Animated.View
          pointerEvents="none"
          style={[styles.highlight, { backgroundColor: colors.surface }, highlightStyle]}
        />
        {tabs.map((tab, index) => {
          const active = tab.key === shownTab;
          const Icon = active ? tab.filled : tab.stroke;
          const tint = active ? colors.textPrimary : colors.textSecondary;
          const dot = dotColor(tab.key);
          return (
            <Pressable
              key={tab.key}
              onPress={() => handlePress(tab.key, index)}
              style={({ pressed }) => [styles.item, pressed && !active && styles.itemPressed]}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={dots[tab.key] ? `${tab.label}, neu` : tab.label}
            >
              <View style={styles.iconBox}>
                <Icon width={ICON_SIZE} height={ICON_SIZE} color={tint} />
                {dot && <View style={[styles.dot, { backgroundColor: dot, borderColor: colors.background }]} />}
              </View>
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.3}
                style={[styles.label, { color: tint }, active && styles.labelActive]}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  rail: {
    justifyContent: 'center',
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  item: {
    width: NAV_RAIL_WIDTH,
    height: ITEM_HEIGHT,
    paddingTop: ITEM_TOP_PAD,
    alignItems: 'center',
  },
  itemPressed: {
    opacity: 0.6,
  },
  highlight: {
    position: 'absolute',
    top: ITEM_TOP_PAD,
    left: (NAV_RAIL_WIDTH - HIGHLIGHT_WIDTH) / 2,
    width: HIGHLIGHT_WIDTH,
    height: HIGHLIGHT_HEIGHT,
    borderRadius: HIGHLIGHT_HEIGHT / 2,
  },
  iconBox: {
    width: HIGHLIGHT_WIDTH,
    height: HIGHLIGHT_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    position: 'absolute',
    top: 2,
    right: 12,
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 1,
  },
  label: {
    marginTop: 4,
    fontFamily: fontFamily.medium,
    fontSize: 11,
    lineHeight: 14,
  },
  labelActive: {
    fontFamily: fontFamily.semiBold,
  },
});
