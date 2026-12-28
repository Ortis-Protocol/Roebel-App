import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useNavRail } from '@/lib/layout/useLayoutClass';
import { PROGRESSIVE_BLUR_SUPPORTED } from '@/components/ProgressiveBlurEdges';
import { GLASS_SCRIM_REACH, glassBarFootprint } from '@/lib/glass-tab-geometry';
import { useNavBarStyle } from '@/lib/nav-bar-style';

/**
 * Height of the blurred band a page puts behind the floating glass pill
 * (`ProgressiveBlurEdges bottom`, with `fadeOut={navCompact}`). It starts where
 * the pill's own fade starts. 0 where the blur is not supported, with the standard bar, which slides off
 * the screen and would leave a blurred strip behind, and with the side rail.
 */
export function useNavBlurBand(): number {
  const insets = useSafeAreaInsets();
  const rail = useNavRail();
  const navBarStyle = useNavBarStyle();
  if (!PROGRESSIVE_BLUR_SUPPORTED || rail || navBarStyle === 'standard') return 0;
  return glassBarFootprint(insets.bottom) + GLASS_SCRIM_REACH;
}
