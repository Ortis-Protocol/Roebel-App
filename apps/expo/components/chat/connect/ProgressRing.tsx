import React, { useEffect } from 'react';
import Svg, { Circle } from 'react-native-svg';
import Animated, {
  Easing, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';

type Props = { size: number; stroke: number; color: string; track: string; /** 0..1 filled part. */ value: number; spinning?: boolean };

/** Ring with a filled part: still as a count, turning as a loader. */
export function ProgressRing({ size, stroke, color, track, value, spinning = false }: Props) {
  const reduce = useReducedMotion();
  const turn = useSharedValue(0);
  useEffect(() => {
    if (!spinning) return;
    // Reduced motion: still turns, only slowly, so waiting stays visible.
    turn.set(withRepeat(withTiming(1, { duration: reduce ? 4000 : 1000, easing: Easing.linear }), -1, false));
    return () => cancelAnimation(turn);
  }, [spinning, reduce, turn]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get() * 360}deg` }] }));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <Animated.View style={[{ width: size, height: size }, style]}>
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        {value > 0 ? (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={color}
            strokeWidth={stroke}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${c * Math.min(1, value)} ${c}`}
            rotation={-90}
            origin={`${size / 2}, ${size / 2}`}
          />
        ) : null}
      </Svg>
    </Animated.View>
  );
}
