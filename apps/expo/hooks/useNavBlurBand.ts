import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useNavRail } from '@/lib/layout/useLayoutClass';
import { glassBarFootprint } from '@/lib/glass-tab-geometry';
import { useNavBarStyle } from '@/lib/nav-bar-style';

/** How far the blur starts above the pill. */
const REACH = 24;

/**
 * Height of the blurred band a page puts behind the floating glass pill
 * (`ProgressiveBlurEdges bottom`). 0 with the standard bar, which slides off
 * the screen and would leave a blurred strip behind, and with the side rail.
 */
export function useNavBlurBand(): number {
  const insets = useSafeAreaInsets();
  const rail = useNavRail();
  const navBarStyle = useNavBarStyle();
  if (rail || navBarStyle === 'standard') return 0;
  return glassBarFootprint(insets.bottom) + REACH;
}
