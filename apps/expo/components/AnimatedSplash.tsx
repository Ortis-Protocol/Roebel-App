import React, { useEffect, useState } from 'react';
import { Animated, Dimensions, Easing, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

/** Same blue as the native splash (app.config.ts, expo-splash-screen). */
const SKY = '#7DCFFF';

// The app icon's flower (master: assets/brand/app-icon.svg), bounds 17..94 x 18..92.3 units,
// centre 55.5 / 55.15.
const FLOWER_PATH =
  'M55.3566 18C62.8754 18 69.8499 24.0032 69.8501 32.4921C69.8501 36.2855 68.9412 40.134 67.4343 43.5088C68.0171 42.754 68.6266 42.0531 69.2563 41.4233C75.259 35.4207 83.8955 33.8107 89.7516 39.6668C95.0678 44.9835 95.7541 54.1595 89.7516 60.162C86.7738 63.1398 81.7912 65.6901 76.8778 66.8594C82.2285 70.0725 91.0714 80.6566 76.6916 90.0674C70.4002 94.1847 61.9593 93.5368 56.8934 84.7627C56.2754 83.6922 55.7409 82.4629 55.2926 81.1346C54.8443 82.4629 54.3098 83.6922 53.6917 84.7627C48.6259 93.5365 40.1864 94.1845 33.895 90.0674C19.4063 80.5855 28.4917 69.9113 33.8281 66.7866C29.011 65.5868 24.1666 63.0803 21.2483 60.162C15.2459 54.1596 15.9322 44.9835 21.2483 39.6668C27.1044 33.8107 35.7423 35.4207 41.745 41.4233C42.2796 41.958 42.799 42.5447 43.3007 43.1712C41.7804 39.7671 40.8645 35.9865 40.8645 32.4921C40.8648 24.0034 47.838 18.0002 55.3566 18Z';
const FLOWER_UNITS = 77;
// The tile is a square of sky around the flower; everything outside it is a plain native frame.
const TILE_UNITS = 88;
const TILE_X = 55.5 - TILE_UNITS / 2;
const TILE_Y = 55.15 - TILE_UNITS / 2;
const VIEW_BOX = `${TILE_X} ${TILE_Y} ${TILE_UNITS} ${TILE_UNITS}`;
// Sky square with the flower cut out of it (even-odd): the app shows through the flower shape.
const CUTOUT_PATH = `M${TILE_X} ${TILE_Y}h${TILE_UNITS}v${TILE_UNITS}h${-TILE_UNITS}z ${FLOWER_PATH}`;

// Native splash: 200 dp image in which the flower takes 60 % (scripts/render-app-icons.py).
const FLOWER_SIZE = 200 * 0.6;
// react-native-svg rasterises once at layout size. The tile is laid out RES times bigger than it
// starts and scaled down, so the flower edge stays sharp for the first part of the zoom.
const RES = 3;
const TILE_SIZE = ((FLOWER_SIZE * TILE_UNITS) / FLOWER_UNITS) * RES;
const START_SCALE = 1 / RES;

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('window');
const HALF_DIAGONAL = Math.sqrt(SCREEN_W * SCREEN_W + SCREEN_H * SCREEN_H) / 2;

// The screen is fully open once the notches between the petals (about 17 units from the centre)
// have passed the screen corners.
const NOTCH_R = (17 / FLOWER_UNITS) * FLOWER_SIZE;
const END_SCALE = (START_SCALE * HALF_DIAGONAL * 1.1) / NOTCH_R;
// Plain sky around the tile; wide enough to cover the screen at the smallest scale.
const FRAME_W = Math.ceil((HALF_DIAGONAL * 1.15) / (START_SCALE * 0.9));

/**
 * AnimatedSplash — the flower opens onto the app, on top of the native expo-splash-screen.
 *
 * The first frame equals the native splash (white flower on sky blue), so the hand-off is
 * invisible. Then:
 *   1. the flower dips slightly (anticipation) and its white fill fades: the app shows through
 *      the flower shape,
 *   2. the flower-shaped opening grows, without turning, until it is larger than the screen.
 *
 * The app underneath is already mounted, so nothing waits on this; ~580 ms in total. `onFinish`
 * fires when the opening is complete so the parent can unmount the overlay.
 */
export default function AnimatedSplash({ onFinish }: { onFinish: () => void }) {
  const [scale] = useState(() => new Animated.Value(START_SCALE));
  const [fill] = useState(() => new Animated.Value(1));
  const [sky] = useState(() => new Animated.Value(1));

  useEffect(() => {
    Animated.parallel([
      Animated.sequence([
        Animated.timing(scale, {
          toValue: START_SCALE * 0.9,
          duration: 170,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(scale, {
          toValue: END_SCALE,
          duration: 410,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
      // White flower -> window onto the app.
      Animated.timing(fill, {
        toValue: 0,
        duration: 200,
        delay: 60,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      // The last stretch of sky fades, so the enlarged edge never looks soft.
      Animated.timing(sky, {
        toValue: 0,
        duration: 150,
        delay: 430,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished) onFinish();
    });
  }, [scale, fill, sky, onFinish]);

  return (
    <Animated.View pointerEvents="none" style={[styles.overlay, { opacity: sky }]}>
      <Animated.View style={[styles.stage, { transform: [{ scale }] }]}>
        {/* Plain sky outside the tile (native border: sharp at any scale). */}
        <View style={styles.frame} />
        {/* Sky with the flower cut out. */}
        <Svg width={TILE_SIZE} height={TILE_SIZE} viewBox={VIEW_BOX} style={styles.tile}>
          <Path d={CUTOUT_PATH} fill={SKY} fillRule="evenodd" />
        </Svg>
        {/* The white flower of the native splash, fading into the opening. */}
        <Animated.View style={[styles.tile, { opacity: fill }]}>
          <Svg width={TILE_SIZE} height={TILE_SIZE} viewBox={VIEW_BOX}>
            <Path d={FLOWER_PATH} fill="#FFFFFF" />
          </Svg>
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stage: {
    width: TILE_SIZE,
    height: TILE_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Inner opening is 2 px smaller than the tile, so no gap can show at the seam.
  frame: {
    position: 'absolute',
    width: TILE_SIZE - 2 + FRAME_W * 2,
    height: TILE_SIZE - 2 + FRAME_W * 2,
    borderWidth: FRAME_W,
    borderColor: SKY,
  },
  tile: {
    position: 'absolute',
    width: TILE_SIZE,
    height: TILE_SIZE,
  },
});
