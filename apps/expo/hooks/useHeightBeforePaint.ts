import { useLayoutEffect, useState, type RefObject } from 'react';
import type { ViewInstance } from 'react-native';

/**
 * Height of a floating header, known before the first paint. With onLayout alone the content (and
 * its skeleton) is drawn once at the wrong offset and then jumps. Keep onLayout for later changes.
 */
export function useHeightBeforePaint(ref: RefObject<ViewInstance | null>, initial: number) {
  const [height, setHeight] = useState(initial);
  useLayoutEffect(() => {
    ref.current?.measure?.((_x, _y, _w, h) => {
      if (h > 0) setHeight(Math.round(h));
    });
  }, [ref]);
  return [height, setHeight] as const;
}
