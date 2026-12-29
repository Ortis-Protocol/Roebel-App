/**
 * A horizontal row of picture cards whose colours shimmer on the glass pill while it is swiped
 * (components/navigation/NavReflection). A FlatList with four extra props; on screens without a
 * NavReflectionProvider it is just that list.
 */
import React, { useEffect, useId, useMemo } from 'react';
import type { FlatListProps, GestureResponderEvent, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import Animated, { useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { useNavReflection, type ReflectionSource } from '@/lib/navigation/nav-reflection';
import { REFLECTION_TILE_CARDS } from '@/lib/navigation/reflection-strip';
import { warmReflectionTile } from '@/lib/navigation/reflection-tiles';

type Props<T> = Omit<FlatListProps<T>, 'data' | 'horizontal' | 'onScroll' | 'CellRendererComponent'> & {
  data: readonly T[];
  /** The picture on a card. Must be a stable function (module level). */
  imageOf: (item: T) => string | null | undefined;
  cardWidth: number;
  /** Width / height of the picture on the card. */
  cardAspect: number;
  /** Space between two cards. */
  gap: number;
  /** Space before the first card. */
  inset?: number;
};

export default function ReflectiveRail<T>({
  data,
  imageOf,
  cardWidth,
  cardAspect,
  gap,
  inset = 16,
  onTouchStart,
  onScrollBeginDrag,
  ...rest
}: Props<T>) {
  const store = useNavReflection();
  const id = useId();
  const x = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    x.value = event.contentOffset.x;
  });

  const source = useMemo<ReflectionSource>(
    () => ({
      id,
      x,
      loop: 0,
      uris: data.map((item) => imageOf(item) || null),
      layout: { start: inset, cardWidth, interval: cardWidth + gap, cardAspect },
    }),
    [id, x, data, imageOf, inset, cardWidth, gap, cardAspect],
  );
  useEffect(() => store?.update(source), [store, source]);
  useEffect(() => () => store?.hide(id), [store, id]);

  return (
    <Animated.FlatList
      {...rest}
      horizontal
      data={data as T[]}
      onScroll={onScroll}
      scrollEventThrottle={1}
      onTouchStart={(event: GestureResponderEvent) => {
        onTouchStart?.(event);
        // A head start on the colours, before the row moves.
        if (store) {
          warmReflectionTile(Math.floor(x.get() / ((cardWidth + gap) * REFLECTION_TILE_CARDS)), source.uris);
        }
      }}
      onScrollBeginDrag={(event: NativeSyntheticEvent<NativeScrollEvent>) => {
        onScrollBeginDrag?.(event);
        store?.show(source);
      }}
    />
  );
}
