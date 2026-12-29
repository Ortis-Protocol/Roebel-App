/**
 * The reflection along the upper edge of the glass pill: the row swiped last, mirrored and blurred,
 * moving in step with the finger. Rows are cross-faded, never cut. Drawn between the glass and the
 * icons. How the picture is made: lib/navigation/reflection-strip.
 */
import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { MOTION_DURATION, MOTION_EASING } from '@/constants/motion';
import { useTheme } from '@/context/ThemeContext';
import { GLASS_PILL_BORDER } from '@/lib/glass-tab-geometry';
import { useNavReflection, type NavReflectionStore, type ReflectionSource } from '@/lib/navigation/nav-reflection';
import { REFLECTION_HEIGHT, reflectionTileCount, reflectionTileFrame } from '@/lib/navigation/reflection-strip';
import { drawReflectionTile } from '@/lib/navigation/reflection-tiles';

const CROSS_FADE = { duration: MOTION_DURATION.sheet, easing: MOTION_EASING.easeInOut } as const;
/** Strength on the glass: enough to read as light, never as a coloured bar behind the icons. */
const STRENGTH = { light: 0.6, dark: 0.85 } as const;

type Props = {
  /** The pill's current outer width (it shrinks on scroll). */
  pillWidth: SharedValue<number>;
};

export default function NavReflection({ pillWidth }: Props) {
  const store = useNavReflection();
  return store ? <Layers store={store} pillWidth={pillWidth} /> : null;
}

function Layers({ store, pillWidth }: Props & { store: NavReflectionStore }) {
  const source = useSyncExternalStore(store.subscribe, store.get, store.get);
  // The shown row and the one before it, which is fading out.
  const [layers, setLayers] = useState<ReflectionSource[]>(source ? [source] : []);
  if (source && layers[layers.length - 1] !== source) {
    setLayers([...layers.filter((layer) => layer.id !== source.id).slice(-1), source]);
  }

  return (
    <View pointerEvents="none" style={styles.clip}>
      {layers.map((layer) => (
        <Layer
          key={layer.id}
          source={layer}
          active={layer.id === source?.id}
          store={store}
          pillWidth={pillWidth}
        />
      ))}
    </View>
  );
}

function Layer({
  source,
  active,
  store,
  pillWidth,
}: Props & { source: ReflectionSource; active: boolean; store: NavReflectionStore }) {
  const { isDark } = useTheme();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const { x, loop, uris, layout } = source;
  const { travel, anchor } = store;
  const strength = isDark ? STRENGTH.dark : STRENGTH.light;
  const tileCount = reflectionTileCount(uris.length);
  const firstTile = reflectionTileFrame(0, layout);
  const tileLeft = firstTile.left;
  const tileWidth = firstTile.width;

  // Only the tile on screen and its neighbours are mounted.
  const [tile, setTile] = useState(0);
  useAnimatedReaction(
    () => {
      const offset = loop > 0 ? ((x.value % loop) + loop) % loop : x.value;
      return Math.floor((offset + windowWidth / 2 - tileLeft) / tileWidth);
    },
    (next, previous) => {
      if (next !== previous) runOnJS(setTile)(next);
    },
    [x, loop, windowWidth, tileLeft, tileWidth],
  );

  const shown = useSharedValue(0);
  useEffect(() => {
    shown.set(withTiming(active ? 1 : 0, CROSS_FADE));
  }, [active, shown]);

  const fadeStyle = useAnimatedStyle(() => {
    const away = Math.abs(travel.value - anchor.value);
    const near = interpolate(away, [windowHeight * 0.4, windowHeight * 0.9], [1, 0], Extrapolation.CLAMP);
    return { opacity: shown.value * near * strength };
  }, [windowHeight, strength]);

  const moveStyle = useAnimatedStyle(() => {
    const offset = loop > 0 ? ((x.value % loop) + loop) % loop : x.value;
    const pillLeft = (windowWidth - pillWidth.value) / 2 + GLASS_PILL_BORDER;
    return { transform: [{ translateX: -offset - pillLeft }] };
  }, [x, loop, windowWidth]);

  const tiles: number[] = [];
  for (let i = Math.max(0, tile - 1); i <= Math.min(tileCount - 1, tile + 1); i++) tiles.push(i);

  return (
    <Animated.View style={[styles.layer, fadeStyle]}>
      <Animated.View style={[styles.strip, moveStyle]}>
        {tiles.map((index) => (
          <Tile key={index} index={index} source={source} />
        ))}
      </Animated.View>
    </Animated.View>
  );
}

function Tile({ index, source }: { index: number; source: ReflectionSource }) {
  const [uri, setUri] = useState<string | null>(null);
  const { uris, layout } = source;
  useEffect(() => {
    let alive = true;
    drawReflectionTile(index, uris, layout)
      .then((drawn) => {
        if (alive) setUri(drawn);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [index, uris, layout]);

  // The pictures may arrive after the row is already shown: fade in instead of popping.
  const opacity = useSharedValue(0);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  if (!uri) return null;
  return (
    <Animated.View style={[styles.tile, reflectionTileFrame(index, layout), style]}>
      <Image
        source={{ uri }}
        style={styles.image}
        resizeMode="stretch"
        fadeDuration={0}
        onLoad={() => opacity.set(withTiming(1, CROSS_FADE))}
        accessible={false}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  clip: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: REFLECTION_HEIGHT,
    overflow: 'hidden',
  },
  layer: {
    ...StyleSheet.absoluteFill,
  },
  strip: {
    position: 'absolute',
    top: 0,
    left: 0,
    height: REFLECTION_HEIGHT,
  },
  tile: {
    position: 'absolute',
    top: 0,
    height: REFLECTION_HEIGHT,
  },
  image: {
    width: '100%',
    height: '100%',
  },
});
