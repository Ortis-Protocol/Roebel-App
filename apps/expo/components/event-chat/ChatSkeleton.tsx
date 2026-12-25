// Loading state of a chat: grey message bubbles in a conversation's rhythm (others left with a
// round picture, own ones right), pulsing, plus a "typing" bubble with three hopping dots.
import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Skeleton from '@/components/ui/Skeleton';
import { useTheme } from '@/context/ThemeContext';

const ROWS: { own: boolean; w: number; h: number }[] = [
  { own: false, w: 0.55, h: 40 },
  { own: false, w: 0.38, h: 40 },
  { own: true, w: 0.5, h: 40 },
  { own: false, w: 0.66, h: 62 },
  { own: true, w: 0.32, h: 40 },
  { own: true, w: 0.58, h: 62 },
  { own: false, w: 0.44, h: 40 },
];

function TypingDots() {
  const { isDark } = useTheme();
  const dots = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.stagger(140, dots.map((d) => Animated.sequence([
        Animated.timing(d, { toValue: 1, duration: 260, useNativeDriver: true }),
        Animated.timing(d, { toValue: 0, duration: 260, useNativeDriver: true }),
      ]))),
    );
    loop.start();
    return () => loop.stop();
  }, [dots]);
  return (
    <View style={[styles.typing, { backgroundColor: isDark ? '#2A2D31' : '#E7EAEE' }]}>
      {dots.map((d, i) => (
        <Animated.View
          key={i}
          style={[styles.dot, { backgroundColor: isDark ? '#6B6F76' : '#A8A29E' }, {
            opacity: d.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }),
            transform: [{ translateY: d.interpolate({ inputRange: [0, 1], outputRange: [0, -3] }) }],
          }]}
        />
      ))}
    </View>
  );
}

export function ChatSkeleton({ paddingTop = 0, paddingBottom = 0 }: { paddingTop?: number; paddingBottom?: number }) {
  return (
    <View style={[styles.wrap, { paddingTop, paddingBottom }]} accessibilityLabel="Chat wird geladen" accessibilityRole="progressbar">
      {ROWS.map((r, i) => (
        <View key={i} style={[styles.row, r.own && styles.own]}>
          {!r.own ? <Skeleton width={28} height={28} radius={14} /> : null}
          <Skeleton width={`${Math.round(r.w * 100)}%`} height={r.h} radius={18} />
        </View>
      ))}
      <View style={styles.row}>
        <Skeleton width={28} height={28} radius={14} />
        <TypingDots />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 16, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  own: { justifyContent: 'flex-end' },
  typing: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 36, paddingHorizontal: 14, borderRadius: 18 },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
});
