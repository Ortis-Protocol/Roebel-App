/**
 * How far the glass pill is shrunk (0 = full size, 1 = compact), shared by every glass bar like the
 * highlight in ./tab-selection: each section draws its own bar, so a size kept per bar would jump
 * at every tab switch. Only the bar on screen drives it (components/navigation/GlassTabBar).
 */
import { Easing, makeMutable } from 'react-native-reanimated';

/**
 * One motion for everything that reacts to the scroll direction together with the bar, on every tab
 * (Austausch included). Eased at both ends so the change reads as a glide (Max 2026-12-18).
 */
export const NAV_SLIDE = { duration: 420, easing: Easing.inOut(Easing.quad) } as const;

export const navCompact = makeMutable(0);
