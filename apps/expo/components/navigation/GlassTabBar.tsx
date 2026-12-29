/**
 * "Glas" bottom navigation (Profil → Darstellung → Navigationsleiste).
 *
 * A floating pill inset from the screen edges: very light glass, a 1 px
 * light rim and a soft wide shadow. The active tab sits in a stadium
 * highlight (filled icon); inactive tabs show the outline icon in mid grey.
 * Icons only (Max 2026-12-18): the names live in the accessibility labels and
 * in the standard bar, which is the default from 40 on (lib/nav-bar-style).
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
 * the icons readable over busy content. Scrolling down fades it out and
 * shrinks the pill (narrower, a little lower); scrolling up or reaching the
 * top brings both back. The pill itself never leaves the screen
 * (Max 2026-12-18). Real width and height, not a scale: icons keep their
 * shape and the Android blur keeps sampling the right area.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  interpolate,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import GlassSurface from '@/components/GlassSurface';
import NavReflection from '@/components/navigation/NavReflection';
import { useTheme } from '@/context/ThemeContext';
import { LiquidGlassView, useLiquidGlass } from '@/lib/liquidGlass';
import {
  GLASS_HIGHLIGHT_HEIGHT,
  GLASS_PILL_BORDER,
  GLASS_PILL_COMPACT_HEIGHT,
  GLASS_PILL_HEIGHT,
  GLASS_PILL_INSET,
  GLASS_PILL_TOP_GAP,
  GLASS_SCRIM_REACH,
  glassBarFootprint,
  glassPillBottomGap,
  glassPillCompactWidth,
  glassPillWidth,
} from '@/lib/glass-tab-geometry';
import { glassPillPalette } from '@/lib/glass-pill-palette';
import { NAV_SLIDE, navCompact } from '@/lib/navigation/nav-compact';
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
  /** Page colour the fade ends in (default `colors.background`). */
  scrimColor?: string;
  /** Lighter fade, for pages that already blur behind the pill (hooks/useNavBlurBand). */
  softScrim?: boolean;
  /**
   * Whether this bar may move the shared highlight to its own tab (the bar on screen). A bar that
   * re-renders behind a detail page must not pull the highlight away from the visible one.
   */
  follow?: boolean;
  /** This bar's section is on screen: only then may it set the shared size. */
  focused?: boolean;
  /** The host's scroll latch: false while the user scrolls down. Omitted = always full size. */
  expanded?: { readonly value: boolean };
};

const ICON_SIZE = 26;

/** `#rrggbb` + alpha byte; other colour formats fall back to clear / the colour itself. */
function withAlpha(color: string, alpha: string): string {
  if (/^#[0-9a-f]{6}$/i.test(color)) return `${color}${alpha}`;
  return alpha === '00' ? 'transparent' : color;
}

export default function GlassTabBar<K extends string>({ tabs, activeKey, onTabPress, scrim = true, scrimColor, softScrim = false, follow = true, focused = true, expanded }: Props<K>) {
  const { colors, isDark, variant } = useTheme();
  const fade = scrimColor ?? colors.background;
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const liquid = useLiquidGlass();

  // `activeKey` is already the shared (optimistic) selection — see BottomNavigation.
  const activeIndex = Math.max(0, tabs.findIndex((t) => t.key === activeKey));

  // Known up front from the window, so the highlight is in place on the very
  // first frame of a freshly mounted bar (no onLayout pass).
  const { width: windowWidth } = useWindowDimensions();
  const tabCount = tabs.length;
  const fullWidth = glassPillWidth(windowWidth);
  const compactWidth = glassPillCompactWidth(windowWidth, tabCount);

  // The bar on screen sets the shared size from its host's scroll latch.
  useAnimatedReaction(
    () => (focused ? (expanded ? expanded.value : true) : null),
    (next, previous) => {
      if (next === null || next === previous) return;
      navCompact.value = withTiming(next ? 0 : 1, NAV_SLIDE);
    },
    [focused, expanded],
  );
  // Every bar reads the shared size, but bars behind other screens hold still: the sections stay
  // mounted, and laying out five hidden pills per frame would cost the scroll.
  const compact = useSharedValue(navCompact.value);
  useAnimatedReaction(
    () => (follow ? navCompact.value : null),
    (next) => {
      if (next !== null) compact.value = next;
    },
    [follow],
  );
  const pillWidth = useDerivedValue(
    () => interpolate(compact.value, [0, 1], [fullWidth, compactWidth]),
    [fullWidth, compactWidth],
  );
  const pillStyle = useAnimatedStyle(() => {
    const height = interpolate(compact.value, [0, 1], [GLASS_PILL_HEIGHT, GLASS_PILL_COMPACT_HEIGHT]);
    return {
      width: pillWidth.value,
      height,
      borderRadius: height / 2,
    };
  }, [fullWidth, compactWidth]);
  const scrimStyle = useAnimatedStyle(() => ({ opacity: 1 - compact.value }));

  // Catches selections that did not come from a press (Android Back, deep links, a detail page's
  // bar). A press already moved the highlight, so this is then a no-op.
  useEffect(() => {
    if (follow) moveHighlight(activeIndex, !reduceMotion);
  }, [activeIndex, reduceMotion, follow]);

  const highlightStyle = useAnimatedStyle(() => {
    'worklet';
    const i = highlightIndex.value;
    const tabWidth = Math.max(0, (pillWidth.value - (GLASS_PILL_INSET + GLASS_PILL_BORDER) * 2) / tabCount);
    const height =
      GLASS_HIGHLIGHT_HEIGHT - compact.value * (GLASS_PILL_HEIGHT - GLASS_PILL_COMPACT_HEIGHT);
    return {
      width: tabWidth,
      height,
      borderRadius: height / 2,
      opacity: i < 0 ? 0 : 1,
      transform: [{ translateX: GLASS_PILL_INSET + Math.max(0, i) * tabWidth }],
    };
  }, [fullWidth, compactWidth, tabCount]);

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
        <Animated.View
          pointerEvents="none"
          style={[styles.scrim, { height: footprint + GLASS_SCRIM_REACH }, scrimStyle]}
        >
          <LinearGradient
            colors={
              softScrim
                ? [withAlpha(fade, '00'), withAlpha(fade, '33'), withAlpha(fade, '80'), withAlpha(fade, 'B3')]
                : [withAlpha(fade, '00'), withAlpha(fade, '80'), withAlpha(fade, 'E6'), withAlpha(fade, 'FF')]
            }
            locations={[0, 0.3, 0.65, 1]}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      )}
      <View style={styles.slot} pointerEvents="box-none">
      <Animated.View style={[{ boxShadow: palette.shadow } as object, pillStyle]}>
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

          {/* Colours of the row swiped last, moving with it. */}
          <NavReflection pillWidth={pillWidth} />

          <Animated.View
            pointerEvents="none"
            style={[styles.highlight, { backgroundColor: palette.highlight }, highlightStyle]}
          />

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
                </Pressable>
              );
            })}
          </View>
        </View>
      </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'stretch',
  },
  /** Keeps the bar's footprint while the pill shrinks towards its bottom edge. */
  slot: {
    height: GLASS_PILL_HEIGHT,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  scrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  pill: {
    flex: 1,
    borderRadius: GLASS_PILL_HEIGHT / 2,
    borderWidth: GLASS_PILL_BORDER,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  highlight: {
    position: 'absolute',
    left: 0,
    top: GLASS_PILL_INSET,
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
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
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
