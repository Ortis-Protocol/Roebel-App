/**
 * Confetti — one burst of paper pieces falling over the whole screen.
 * Purely decorative: no touches, one shared progress value drives every piece.
 */
import React, { useEffect, useMemo } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

const COLORS = ['#00498B', '#F5B700', '#FF6B5B', '#2FBF71', '#5AC8FA', '#B072E8', '#FF9FC4'];
const PIECES = 70;
export const CONFETTI_DURATION_MS = 2600;

type Piece = {
  x: number;
  drift: number;
  delay: number;
  fall: number;
  spin: number;
  w: number;
  h: number;
  round: boolean;
  color: string;
};

function makePieces(width: number): Piece[] {
  return Array.from({ length: PIECES }, (_, i) => {
    const round = i % 5 === 0;
    const size = 7 + Math.random() * 5;
    return {
      x: Math.random() * width,
      drift: (Math.random() - 0.5) * 120,
      // Start and finish as fractions of the whole run, so every piece is gone at the end.
      delay: Math.random() * 0.3,
      fall: 0.55 + Math.random() * 0.15,
      spin: (Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 540),
      w: size,
      h: round ? size : size * 1.6,
      round,
      color: COLORS[i % COLORS.length],
    };
  });
}

function ConfettiPiece({ piece, progress, height }: { piece: Piece; progress: SharedValue<number>; height: number }) {
  const style = useAnimatedStyle(() => {
    const local = Math.min(1, Math.max(0, (progress.get() - piece.delay) / piece.fall));
    const y = interpolate(local, [0, 1], [-40, height + 40]);
    const sway = Math.sin(local * Math.PI * 3) * 14;
    return {
      opacity: local <= 0 || local >= 1 ? 0 : 1,
      transform: [
        { translateX: piece.x + piece.drift * local + sway },
        { translateY: y },
        { rotate: `${piece.spin * local}deg` },
        { rotateX: `${piece.spin * 0.6 * local}deg` },
      ],
    };
  });
  return (
    <Animated.View
      style={[
        styles.piece,
        { width: piece.w, height: piece.h, borderRadius: piece.round ? piece.w / 2 : 2, backgroundColor: piece.color },
        style,
      ]}
    />
  );
}

type Props = {
  /** Change to fire a new burst. */
  burstKey: number;
  onDone?: () => void;
};

export default function Confetti({ burstKey, onDone }: Props) {
  const { width, height } = useWindowDimensions();
  const progress = useSharedValue(0);
  // New pieces per burst so two bursts never look the same.
  const pieces = useMemo(() => makePieces(width), [width, burstKey]);

  useEffect(() => {
    progress.set(0);
    progress.set(
      withTiming(1, { duration: CONFETTI_DURATION_MS, easing: Easing.linear }, (finished) => {
        if (finished && onDone) runOnJS(onDone)();
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [burstKey]);

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {pieces.map((p, i) => (
        <ConfettiPiece key={`${burstKey}-${i}`} piece={p} progress={progress} height={height} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  piece: { position: 'absolute', top: 0, left: 0 },
});
