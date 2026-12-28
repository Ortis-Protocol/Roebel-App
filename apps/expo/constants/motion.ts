/**
 * Motion tokens — the ONE place for durations, curves, springs, scales and
 * travel distances. Components never invent their own curve.
 *
 * Rules (interfaces.dev /better-motion):
 *  - Frequency decides motion: keystrokes, row presses and tab content change
 *    instantly or within 150 ms; expressive motion only for rare moments
 *    (success, first load, reward).
 *  - Enters/exits/state changes ease out; continuous loaders are linear;
 *    things with weight (sheets, drags, morphs) spring — with NO bounce.
 *  - Exits are shorter and travel less than enters.
 *  - Colour / opacity alone never spring.
 *  - Motion is never the only cue: every state also changes colour, icon or label.
 *  - Under reduced motion, travel/scale becomes a short opacity cross-fade.
 */
import { Easing } from "react-native-reanimated";

export const MOTION_DURATION = {
  instant: 100,
  /** Press scale, micro swaps, colour/opacity state changes. */
  press: 150,
  /** Exits are shorter than enters. */
  exit: 150,
  /** Text / icon swaps. */
  swap: 180,
  /** Popovers, small cards, toasts. */
  menu: 250,
  /** Trays, modals, step height morphs. */
  tray: 350,
  /** Main-navigation icon on tap: all its staggered parts together (Max 2026-12-28). */
  tabIcon: 480,
  /** Full sheets / large panels. */
  sheet: 400,
  /** Stagger between staged chunks — infrequent entrances only. */
  stagger: 100,
  /** Reduced-motion replacement cross-fade. */
  reduced: 120,
} as const;

export const MOTION_EASING = {
  /** Standard enter / exit / state curve. */
  easeOut: Easing.bezier(0.2, 0, 0, 1),
  easeInOut: Easing.bezier(0.4, 0, 0.2, 1),
  /** Continuous loaders only. */
  linear: Easing.linear,
} as const;

/** `withTiming` configs built from the tokens above. */
export const MOTION_TIMING = {
  press: { duration: MOTION_DURATION.press, easing: MOTION_EASING.easeOut },
  exit: { duration: MOTION_DURATION.exit, easing: MOTION_EASING.easeOut },
  swap: { duration: MOTION_DURATION.swap, easing: MOTION_EASING.easeOut },
  menu: { duration: MOTION_DURATION.menu, easing: MOTION_EASING.easeOut },
  tray: { duration: MOTION_DURATION.tray, easing: MOTION_EASING.easeOut },
  reduced: { duration: MOTION_DURATION.reduced, easing: MOTION_EASING.easeOut },
} as const;

/**
 * Zero-bounce springs (dampingRatio 1 = critically damped). Reanimated 4
 * takes `duration` + `dampingRatio`; these retarget smoothly when the user
 * reverses mid-flight, unlike fixed timelines.
 */
export const MOTION_SPRING = {
  /** Small swaps, icon morphs, pills, digit glides. */
  snappy: { duration: 300, dampingRatio: 1 },
  /** Tab indicator, segmented control. */
  tab: { duration: 400, dampingRatio: 1 },
  /** Tray height morph, drawer settle. */
  tray: { duration: 450, dampingRatio: 1 },
  /** Press recovery. */
  press: { damping: 18, stiffness: 360, mass: 0.8 },
} as const;

export const MOTION_SCALE = {
  /** Buttons, chips, small cards. */
  press: 0.96,
  /** Large cards and full-width tiles. */
  pressSubtle: 0.98,
  popoverEnter: 0.96,
  modalEnter: 0.98,
  modalExit: 0.99,
  /** Icon cross-fade start/end scale. */
  iconSwap: 0.25,
} as const;

export const MOTION_DISTANCE = {
  textSwap: 4,
  page: 8,
  popover: 12,
  /** Fixed exit travel, never the full container height. */
  exitY: -12,
  /** Horizontal shake amplitude for invalid input. */
  shake: 6,
} as const;
