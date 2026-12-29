import React from 'react';
import { useNavRail } from '@/lib/layout/useLayoutClass';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import ContrastPill from '@/components/ContrastPill';
import ScrollFadePill from '@/components/ScrollFadePill';
import { LocationIcon } from '@/components/Icons';
import { contrastPillBottom } from '@/lib/contrast-pill';

type Props = {
  /**
   * Reanimated shared value driving show/hide-on-scroll (true = visible).
   * Pass a shared value written from a `useAnimatedScrollHandler` so
   * show/hide runs entirely on the UI thread with zero JS re-renders.
   * Defaults to always-visible when omitted.
   */
  visible?: SharedValue<boolean>;
  label?: string;
  href?: string;
  icon?: React.ReactNode;
  accessibilityLabel?: string;
  /** Extra lift, e.g. to clear the Hören mini player. */
  bottomOffset?: number;
};

export default function MapFAB({
  visible,
  label = 'Karte',
  href = '/location',
  icon,
  accessibilityLabel,
  bottomOffset = 0,
}: Props) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const rail = useNavRail();
  // Fallback for callers that don't drive show/hide — created unconditionally
  // to satisfy the rules of hooks, only actually used when `visible` is omitted.
  const alwaysVisible = useSharedValue(true);

  return (
    <ScrollFadePill visible={visible ?? alwaysVisible} bottom={contrastPillBottom(insets.bottom, rail) + bottomOffset}>
      <ContrastPill
        label={label}
        onPress={() => router.push(href as any)}
        leading={icon ?? ((p) => <LocationIcon size={17} color={p.active} />)}
        accessibilityLabel={accessibilityLabel ?? `${label} öffnen`}
      />
    </ScrollFadePill>
  );
}
