import React, { useEffect, useRef } from 'react';
import { Animated, Dimensions, Easing, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

/** Same blue as the native splash (app.config.ts, expo-splash-screen). */
const SKY = '#7DCFFF';

// The app icon's flower (master: assets/brand/app-icon.svg), bounds 17..94 x 18..92.3 units.
const FLOWER_PATH =
  'M55.3566 18C62.8754 18 69.8499 24.0032 69.8501 32.4921C69.8501 36.2855 68.9412 40.134 67.4343 43.5088C68.0171 42.754 68.6266 42.0531 69.2563 41.4233C75.259 35.4207 83.8955 33.8107 89.7516 39.6668C95.0678 44.9835 95.7541 54.1595 89.7516 60.162C86.7738 63.1398 81.7912 65.6901 76.8778 66.8594C82.2285 70.0725 91.0714 80.6566 76.6916 90.0674C70.4002 94.1847 61.9593 93.5368 56.8934 84.7627C56.2754 83.6922 55.7409 82.4629 55.2926 81.1346C54.8443 82.4629 54.3098 83.6922 53.6917 84.7627C48.6259 93.5365 40.1864 94.1845 33.895 90.0674C19.4063 80.5855 28.4917 69.9113 33.8281 66.7866C29.011 65.5868 24.1666 63.0803 21.2483 60.162C15.2459 54.1596 15.9322 44.9835 21.2483 39.6668C27.1044 33.8107 35.7423 35.4207 41.745 41.4233C42.2796 41.958 42.799 42.5447 43.3007 43.1712C41.7804 39.7671 40.8645 35.9865 40.8645 32.4921C40.8648 24.0034 47.838 18.0002 55.3566 18Z';
const FLOWER_UNITS = 77;
const BOX_UNITS = FLOWER_UNITS + 6; // a little air so the outline is never clipped
const VIEW_BOX = `${55.5 - BOX_UNITS / 2} ${55.15 - BOX_UNITS / 2} ${BOX_UNITS} ${BOX_UNITS}`;

// Native splash: 200 dp image in which the flower takes 60 % (scripts/render-app-icons.py).
const FLOWER_SIZE = 200 * 0.6;
const BOX_SIZE = (FLOWER_SIZE * BOX_UNITS) / FLOWER_UNITS;
// react-native-svg rasterises once at layout size, so the flower is laid out bigger and scaled
// down: it stays sharp until it has faded out.
const FLOWER_RES = 2;

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');
const HALF_DIAGONAL = Math.sqrt(SCREEN_W * SCREEN_W + SCREEN_H * SCREEN_H) / 2;

// The opening starts as a circle hidden behind the solid middle of the flower (the notches between
// the petals start at about 17 units).
const HOLE_R = (15 / FLOWER_UNITS) * FLOWER_SIZE;
const FRAME_W = Math.ceil(HALF_DIAGONAL * 1.3);
const HOLE_END_SCALE = (HALF_DIAGONAL * 1.1) / HOLE_R;

/**
 * AnimatedSplash — the flower opens onto the app, on top of the native expo-splash-screen.
 *
 * The first frame equals the native splash, so the hand-off is invisible. Then:
 *   1. the flower dips and turns back a little (anticipation),
 *   2. it blooms: grows, turns forward and fades, while a round opening behind it widens past the
 *      screen corners and shows the app.
 *
 * The opening is a native bordered View, which stays sharp at any scale. The app underneath is
 * already mounted, so nothing waits on this; ~560 ms in total. `onFinish` fires when the opening
 * is complete so the parent can unmount the overlay.
 */
export default function AnimatedSplash({ onFinish }: { onFinish: () => void }) {
  const dip = useRef(new Animated.Value(0)).current;
  const bloom = useRef(new Animated.Value(0)).current;
  const hole = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.sequence([
      Animated.timing(dip, {
        toValue: 1,
        duration: 170,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.parallel([
        Animated.timing(bloom, {
          toValue: 1,
          duration: 300,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(hole, {
          toValue: 1,
          duration: 390,
          easing: Easing.in(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    ]).start(({ finished }) => {
      if (finished) onFinish();
    });
  }, [dip, bloom, hole, onFinish]);

  const flowerStyle = {
    opacity: bloom.interpolate({ inputRange: [0, 0.35, 1], outputRange: [1, 1, 0] }),
    transform: [
      { scale: dip.interpolate({ inputRange: [0, 1], outputRange: [1 / FLOWER_RES, 0.88 / FLOWER_RES] }) },
      { scale: bloom.interpolate({ inputRange: [0, 1], outputRange: [1, 2.4] }) },
      { rotate: dip.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-10deg'] }) },
      { rotate: bloom.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '46deg'] }) },
    ],
  };
  const holeScale = hole.interpolate({ inputRange: [0, 1], outputRange: [1, HOLE_END_SCALE] });

  return (
    <View pointerEvents="none" style={styles.overlay}>
      {/* Sky blue everywhere except the round opening. */}
      <Animated.View style={[styles.frame, { transform: [{ scale: holeScale }] }]} />
      <Animated.View style={[styles.flower, flowerStyle]}>
        <Svg width="100%" height="100%" viewBox={VIEW_BOX}>
          <Path d={FLOWER_PATH} fill="#FFFFFF" />
        </Svg>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  frame: {
    position: 'absolute',
    width: (HOLE_R + FRAME_W) * 2,
    height: (HOLE_R + FRAME_W) * 2,
    borderRadius: HOLE_R + FRAME_W,
    borderWidth: FRAME_W,
    borderColor: SKY,
  },
  flower: {
    position: 'absolute',
    width: BOX_SIZE * FLOWER_RES,
    height: BOX_SIZE * FLOWER_RES,
  },
});
