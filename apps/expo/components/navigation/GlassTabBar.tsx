/**
 * "Glas" bottom navigation (Profil → Darstellung → Navigationsleiste).
 *
 * A floating pill inset from the screen edges: very light glass, a 1 px
 * light rim and a soft wide shadow. The active tab sits in a stadium
 * highlight spanning icon + label (filled icon, bold label); inactive tabs
 * show the outline icon in mid grey.
 *
 * Material per platform:
 *   iOS 26+   Liquid Glass (expo-glass-effect GlassView) with a white tint
 *   iOS < 26  GlassSurface (chrome material BlurView) + a white wash
 *   Android   GlassSurface with androidExperimentalBlur — the screen's ONE
 *             blur sampler (hosts drop their full-width glass in this mode)
 *
 * Every section mounts its own bar, so the selection and the highlight live
 * in one shared store (lib/navigation/tab-selection): all bars show the same
 * tab and the same point of the same slide, and the screen cuts read as one
 * bar. The highlight starts sliding on the UI thread the moment the tab is
 * pressed, before the next screen renders.
 *
 * Behind the pill a soft fade into the page background (Uber-style) keeps
 * the labels readable over busy content; it is part of the bar, so it slides
 * away with the pill when the host hides the nav on scroll.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, useReducedMotion, withTiming } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import GlassSurface from '@/components/GlassSurface';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import { LiquidGlassView, useLiquidGlass } from '@/lib/liquidGlass';
import {
  GLASS_HIGHLIGHT_HEIGHT,
  GLASS_PILL_BORDER,
  glassPillInnerWidth,
  GLASS_PILL_HEIGHT,
  GLASS_PILL_INSET,
  GLASS_PILL_SIDE_MARGIN,
  GLASS_PILL_TOP_GAP,
  glassBarFootprint,
  glassHighlightX,
  glassPillBottomGap,
  glassTabWidth,
} from '@/lib/glass-tab-geometry';
import { glassPillPalette } from '@/lib/glass-pill-palette';
import { highlightIndex, moveHighlight } from '@/lib/navigation/tab-selection';

export type GlassTab<K extends string> = {
  key: K;
  label: string;
  stroke: React.ComponentType<{ width: number; height: number; color: string }>;
  filled: React.ComponentType<{ width: number; height: number; color: string }>;
  /** Small dot on the icon in this colour ("new in Erkunden", unread messages). */
  dotColor?: string;
};

type Props<K extends string> = {
  tabs: readonly GlassTab<K>[];
  activeKey: K;
  onTabPress: (key: K) => void;
  /** Fade behind the pill (default on). Off where a composer sits right above the bar. */
  scrim?: boolean;
  /**
   * Whether this bar may move the shared highlight to its own tab (the bar on screen). A bar that
   * re-renders behind a detail page must not pull the highlight away from the visible one.
   */
  follow?: boolean;
};

const ICON_SIZE = 24;
/** How far the fade reaches above the pill. */
const SCRIM_REACH = 24;

/** `#rrggbb` + alpha byte; other colour formats fall back to clear / the colour itself. */
function withAlpha(color: string, alpha: string): string {
  if (/^#[0-9a-f]{6}$/i.test(color)) return `${color}${alpha}`;
  return alpha === '00' ? 'transparent' : color;
}

export default function GlassTabBar<K extends string>({ tabs, activeKey, onTabPress, scrim = true, follow = true }: Props<K>) {
  const { colors, isDark, variant } = useTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const liquid = useLiquidGlass();

  // `activeKey` is already the shared (optimistic) selection — see BottomNavigation.
  const activeIndex = Math.max(0, tabs.findIndex((t) => t.key === activeKey));

  // Known up front from the window, so the highlight is in place on the very
  // first frame of a freshly mounted bar (no onLayout pass).
  const { width: windowWidth } = useWindowDimensions();
  const pillWidth = glassPillInnerWidth(windowWidth);
  const tabWidth = glassTabWidth(pillWidth, tabs.length);

  // Catches selections that did not come from a press (Android Back, deep links, a detail page's
  // bar). A press already moved the highlight, so this is then a no-op.
  useEffect(() => {
    if (follow) moveHighlight(activeIndex, !reduceMotion);
  }, [activeIndex, reduceMotion, follow]);

  const highlightStyle = useAnimatedStyle(() => {
    'worklet';
    const i = highlightIndex.value;
    return {
      opacity: i < 0 ? 0 : 1,
      transform: [{ translateX: GLASS_PILL_INSET + Math.max(0, i) * tabWidth }],
    };
  }, [tabWidth]);

  // Keyboard: Android resizes the window, which would lift the floating
  // pill onto the keyboard. Slide it away instead (never fade — Liquid
  // Glass stops rendering under opacity < 1).
  const [keyboardUp, setKeyboardUp] = useState(false);
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const a = Keyboard.addListener(showEvt, () => setKeyboardUp(true));
    const b = Keyboard.addListener(hideEvt, () => setKeyboardUp(false));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  const footprint = glassBarFootprint(insets.bottom);
  const hideStyle = useAnimatedStyle(() => {
    'worklet';
    return {
      transform: [{ translateY: withTiming(keyboardUp ? footprint + 24 : 0, { duration: 180 }) }],
    };
  }, [keyboardUp, footprint]);

  const palette = useMemo(
    () => glassPillPalette(isDark, variant),
    [isDark, variant],
  );

  const handlePress = (key: K, index: number) => {
    // UI thread first: the slide runs while JS renders the next screen.
    moveHighlight(index, !reduceMotion);
    onTabPress(key);
  };

  return (
    <Animated.View
      style={[
        styles.container,
        { paddingTop: GLASS_PILL_TOP_GAP, paddingBottom: glassPillBottomGap(insets.bottom) },
        hideStyle,
      ]}
      pointerEvents={keyboardUp ? 'none' : 'box-none'}
    >
      {scrim && (
        <LinearGradient
          pointerEvents="none"
          colors={[withAlpha(colors.background, '00'), withAlpha(colors.background, 'B3'), withAlpha(colors.background, 'E6')]}
          locations={[0, 0.55, 1]}
          style={[styles.scrim, { height: footprint + SCRIM_REACH }]}
        />
      )}
      <View style={[styles.shadowBox, { boxShadow: palette.shadow } as object]}>
        <View style={[styles.pill, { borderColor: palette.rim }]}>
          {liquid && LiquidGlassView ? (
            <LiquidGlassView
              pointerEvents="none"
              glassEffectStyle="regular"
              colorScheme={isDark ? 'dark' : 'light'}
              tintColor={palette.liquidTint}
              style={[StyleSheet.absoluteFill, { borderRadius: GLASS_PILL_HEIGHT / 2 }]}
            />
          ) : (
            <>
              {/* Exactly the standard bar's frosted material — no extra wash on top
                  (it turned the glass into a flat fill). */}
              <GlassSurface androidExperimentalBlur />
            </>
          )}

          {tabWidth > 0 && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.highlight,
                { width: tabWidth, backgroundColor: palette.highlight },
                highlightStyle,
              ]}
            />
          )}

          <View style={styles.row}>
            {tabs.map((tab, index) => {
              const active = tab.key === activeKey;
              const Icon = active ? tab.filled : tab.stroke;
              const tint = active ? palette.active : palette.inactive;
              return (
                <Pressable
                  key={tab.key}
                  onPress={() => handlePress(tab.key, index)}
                  style={({ pressed }) => [styles.tab, pressed && !active && styles.tabPressed]}
                  accessibilityRole="tab"
                  accessibilityLabel={tab.dotColor ? `${tab.label}, neu` : tab.label}
                  accessibilityState={{ selected: active }}
                >
                  <View style={styles.iconBox}>
                    <Icon width={ICON_SIZE} height={ICON_SIZE} color={tint} />
                    {tab.dotColor && (
                      <View style={[styles.dot, { backgroundColor: tab.dotColor, borderColor: isDark ? '#1C1C1E' : '#FFFFFF' }]} />
                    )}
                  </View>
                  <Text
                    numberOfLines={1}
                    style={[styles.label, { color: tint, fontFamily: active ? fontFamily.bold : fontFamily.semiBold }]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: GLASS_PILL_SIDE_MARGIN,
  },
  scrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  shadowBox: {
    borderRadius: GLASS_PILL_HEIGHT / 2,
  },
  pill: {
    height: GLASS_PILL_HEIGHT,
    borderRadius: GLASS_PILL_HEIGHT / 2,
    borderWidth: GLASS_PILL_BORDER,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  highlight: {
    position: 'absolute',
    left: 0,
    top: GLASS_PILL_INSET,
    height: GLASS_HIGHLIGHT_HEIGHT,
    borderRadius: GLASS_HIGHLIGHT_HEIGHT / 2,
  },
  row: {
    flexDirection: 'row',
    paddingHorizontal: GLASS_PILL_INSET,
    height: '100%',
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabPressed: {
    opacity: 0.6,
  },
  iconBox: {
    width: 26,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    // Five tabs: a touch smaller and closer to the icon (Max 2026-12-18).
    marginTop: 2,
    fontSize: 10,
    lineHeight: 12,
    letterSpacing: 0.1,
  },
  dot: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 1,
  },
});
