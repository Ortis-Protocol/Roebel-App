/**
 * Android shared-element transition for detail pages (iOS uses expo-router's
 * Link.AppleZoom instead). Only active in native builds compiled with the
 * Reanimated static flag ENABLE_SHARED_ELEMENT_TRANSITIONS (package.json →
 * reanimated.staticFeatureFlags); older builds ignore sharedTransitionTag.
 */
import { Easing, SharedTransition } from 'react-native-reanimated';

export const EVENT_SHARED_TRANSITION = SharedTransition.duration(320).easing(Easing.bezier(0.2, 0, 0, 1));
