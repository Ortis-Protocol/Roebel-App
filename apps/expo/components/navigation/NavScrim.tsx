/**
 * The soft fade into the page colour behind the glass pill (Uber-style). The bar draws it itself;
 * a page with a pill floating above the bar (Karte, Account wechseln) places <NavScrim /> below
 * that pill and passes `scrim={false}` to the bar. Order there: fade, floating pill, bar, so the
 * pill stays bright at rest and slides BEHIND the bar on scroll.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '@/context/ThemeContext';
import { GLASS_SCRIM_REACH, glassBarFootprint } from '@/lib/glass-tab-geometry';
import { useNavRail } from '@/lib/layout/useLayoutClass';
import { useNavBarStyle } from '@/lib/nav-bar-style';
import { navCompact } from '@/lib/navigation/nav-compact';

/** `#rrggbb` + alpha byte; other colour formats fall back to clear / the colour itself. */
function withAlpha(color: string, alpha: string): string {
  if (/^#[0-9a-f]{6}$/i.test(color)) return `${color}${alpha}`;
  return alpha === '00' ? 'transparent' : color;
}

type Props = {
  /** Page colour the fade ends in (default `colors.background`). */
  color?: string;
  /** Lighter fade, for pages that already blur behind the pill (hooks/useNavBlurBand). */
  soft?: boolean;
};

/** The fade itself, at the bottom of its parent. It clears while the pill is small. */
export function ScrimFade({ color, soft = false, compact }: Props & { compact: { readonly value: number } }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const fade = color ?? colors.background;
  const style = useAnimatedStyle(() => ({ opacity: 1 - compact.value }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.fade, { height: glassBarFootprint(insets.bottom) + GLASS_SCRIM_REACH }, style]}
    >
      <LinearGradient
        colors={
          soft
            ? [withAlpha(fade, '00'), withAlpha(fade, '33'), withAlpha(fade, '80'), withAlpha(fade, 'B3')]
            : [withAlpha(fade, '00'), withAlpha(fade, '80'), withAlpha(fade, 'E6'), withAlpha(fade, 'FF')]
        }
        locations={[0, 0.3, 0.65, 1]}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
}

export default function NavScrim(props: Props) {
  const glass = useNavBarStyle() === 'glass';
  const rail = useNavRail();
  if (!glass || rail) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <ScrimFade {...props} compact={navCompact} />
    </View>
  );
}

const styles = StyleSheet.create({
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
