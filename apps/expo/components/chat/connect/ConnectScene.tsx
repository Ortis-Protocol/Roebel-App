import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Animated, {
  Easing, cancelAnimation, interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withSpring, withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { OrtisMark } from '@/components/brand/OrtisMark';
import { haloShadow, useChatTokens } from '../tokens';

/** link = side by side, orbit = circling while we work, done = the service alone with a check, broken = apart. */
export type ScenePose = 'link' | 'orbit' | 'done' | 'broken';

/** Diameter of both logos; `logo` has to be drawn at this size. */
export const SCENE_LOGO = 64;
const DISC = SCENE_LOGO;
const HEIGHT = 150;
const SIDE = 78;
const ORBIT_X = 33;
const ORBIT_Y = 27;
const LAP_MS = 2600;
const SETTLE = { duration: 600, dampingRatio: 1 } as const;

type Motion = { angle: SharedValue<number>; spread: SharedValue<number>; merge: SharedValue<number> };

/** One disc on the tilted orbit: bottom = near and large, top = far and small. */
function useDiscStyle({ angle, spread, merge }: Motion, side: -1 | 1) {
  return useAnimatedStyle(() => {
    const a = angle.get() + (side === 1 ? 0 : Math.PI);
    const s = spread.get();
    const m = merge.get();
    const depth = Math.sin(a + 0.35);
    const x = interpolate(s, [0, 1], [Math.cos(a) * ORBIT_X, side * SIDE]);
    const y = interpolate(s, [0, 1], [Math.sin(a) * ORBIT_Y, 0]);
    const scale = interpolate(s, [0, 1], [1 + depth * 0.26, 1]);
    const isService = side === 1;
    return {
      zIndex: isService && m > 0 ? 3 : depth > 0 ? 2 : 1,
      opacity: isService ? interpolate(s, [0, 1], [0.86 + depth * 0.14, 1]) : (1 - m) * interpolate(s, [0, 1], [0.86 + depth * 0.14, 1]),
      transform: [
        { translateX: x * (1 - m) },
        { translateY: y * (1 - m) },
        { scale: interpolate(m, [0, 1], [scale, isService ? 1.14 : 0.5]) },
      ],
    };
  });
}

function Dot({ index, pulse, color }: { index: number; pulse: SharedValue<number>; color: string }) {
  const style = useAnimatedStyle(() => {
    // A soft wave running from the app to the service.
    const d = Math.abs(pulse.get() - (index + 0.5) / 4);
    return { opacity: interpolate(Math.min(d, 1 - d), [0, 0.3], [1, 0.25], 'clamp') };
  });
  return <Animated.View style={[styles.dot, { backgroundColor: color }, style]} />;
}

/** Ortis and the other side (`logo`) in the connect sheet. Everything runs on the UI thread. */
export function ConnectScene({ logo, pose, accent }: { logo: React.ReactNode; pose: ScenePose; accent: string }) {
  const t = useChatTokens();
  const reduce = useReducedMotion();
  const angle = useSharedValue(0.2);
  const spread = useSharedValue(pose === 'orbit' && !reduce ? 0 : 1);
  const merge = useSharedValue(pose === 'done' ? 1 : 0);
  const line = useSharedValue(pose === 'link' ? 1 : 0);
  const check = useSharedValue(pose === 'done' ? 1 : 0);
  const pulse = useSharedValue(0);

  useEffect(() => {
    const orbit = pose === 'orbit' && !reduce;
    const move = (v: SharedValue<number>, to: number, delay = 0) =>
      v.set(reduce ? withTiming(to, { duration: 200 }) : withDelay(delay, withSpring(to, SETTLE)));
    move(spread, orbit ? 0 : 1);
    move(merge, pose === 'done' ? 1 : 0);
    const linked = pose === 'link' || (pose === 'orbit' && reduce);
    line.set(withDelay(linked && !reduce ? 260 : 0, withTiming(linked ? 1 : 0, { duration: linked ? 260 : 120, easing: Easing.out(Easing.quad) })));
    // The check lands after the logos have met.
    check.set(pose === 'done' ? withDelay(reduce ? 0 : 380, withSpring(1, { duration: 320, dampingRatio: 1 })) : withTiming(0, { duration: 120 }));
  }, [pose, reduce, spread, merge, line, check]);

  // The lap keeps running while the logos settle, so leaving the orbit never jumps.
  const circling = pose === 'orbit' && !reduce;
  useEffect(() => {
    if (!circling) return;
    const from = angle.get() % (2 * Math.PI);
    angle.set(from);
    angle.set(withRepeat(withTiming(from + 2 * Math.PI, { duration: LAP_MS, easing: Easing.linear }), -1, false));
    return () => {
      // One slow part-lap to glide out of the loop instead of freezing.
      angle.set(withTiming(angle.get() + 0.8, { duration: 600, easing: Easing.out(Easing.quad) }));
    };
  }, [circling, angle]);

  useEffect(() => {
    if (reduce) return;
    pulse.set(withRepeat(withTiming(1, { duration: 1400, easing: Easing.linear }), -1, false));
    return () => cancelAnimation(pulse);
  }, [reduce, pulse]);

  const motion = { angle, spread, merge };
  const appStyle = useDiscStyle(motion, -1);
  const serviceStyle = useDiscStyle(motion, 1);
  const haloStyle = useAnimatedStyle(() => ({ opacity: merge.get(), transform: [{ scale: interpolate(merge.get(), [0, 1], [0.6, 1]) }] }));
  const lineStyle = useAnimatedStyle(() => ({ opacity: line.get(), transform: [{ scale: interpolate(line.get(), [0, 1], [0.9, 1]) }] }));
  const checkStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, check.get() * 2), transform: [{ scale: interpolate(check.get(), [0, 1], [0.25, 1]) }] }));

  return (
    <View style={styles.stage} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Animated.View style={[styles.halo, { backgroundColor: t.closeCircle }, haloStyle]} />
      <Animated.View style={[styles.line, lineStyle]}>
        <Dot index={0} pulse={pulse} color={accent} />
        <Dot index={1} pulse={pulse} color={accent} />
        <View style={[styles.lock, { backgroundColor: t.closeCircle }]}>
          <Feather name="lock" size={13} color={t.textSecondary} />
        </View>
        <Dot index={2} pulse={pulse} color={accent} />
        <Dot index={3} pulse={pulse} color={accent} />
      </Animated.View>
      <Animated.View style={[styles.disc, haloShadow(t, true), { backgroundColor: t.sheetBackground }, appStyle]}>
        <View style={[styles.ortis, { borderColor: t.separator }]}>
          <OrtisMark size={36} />
        </View>
      </Animated.View>
      <Animated.View style={[styles.disc, haloShadow(t, true), { backgroundColor: t.sheetBackground }, serviceStyle]}>
        {logo}
      </Animated.View>
      <Animated.View style={[styles.check, { backgroundColor: t.check, borderColor: t.sheetBackground }, checkStyle]}>
        <Feather name="check" size={16} color="#FFFFFF" />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { height: HEIGHT, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  halo: { position: 'absolute', width: 112, height: 112, borderRadius: 56 },
  disc: { position: 'absolute', width: DISC, height: DISC, borderRadius: DISC / 2 },
  // Black on white in every theme, like the app icon.
  ortis: {
    width: DISC, height: DISC, borderRadius: DISC / 2, borderWidth: StyleSheet.hairlineWidth, backgroundColor: '#FFFFFF',
    alignItems: 'center', justifyContent: 'center',
  },
  line: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
  lock: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginHorizontal: 2 },
  // Sits on the lower right edge of the enlarged logo.
  check: {
    position: 'absolute', width: 34, height: 34, borderRadius: 17, borderWidth: 3, alignItems: 'center', justifyContent: 'center',
    left: '50%', top: '50%', marginLeft: 9, marginTop: 9, zIndex: 4,
  },
});
