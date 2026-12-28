/**
 * Live layout information for screens and components.
 *
 * Never read `Dimensions.get('window')` at module level: the value is frozen at launch and is
 * wrong after a fold / unfold, a rotation or a split-screen resize. Use these hooks instead.
 *
 *   useContentDimensions()  the space a screen really has: the window minus chrome that sits
 *                           beside it (the navigation rail). Same shape as useWindowDimensions,
 *                           so it is a drop-in for card widths, paging and grids.
 *   useLayoutClass()        compact / medium / expanded, from the window width.
 *   useNavRail()            true where the main navigation is the left rail: no bottom bar is
 *                           drawn then, and hosts reserve no space for one.
 */
import React, { createContext, useContext, useMemo } from 'react';
import { useWindowDimensions } from 'react-native';
import { layoutClassFor, usesNavRail, type LayoutClass } from './layout-class';

/** Horizontal space taken from the window by chrome beside the content (0 outside the tab shell). */
const SideChromeContext = createContext(0);

/** Wraps content that sits beside `width` dp of side chrome, so width math inside stays right. */
export function ContentFrame({ sideChrome, children }: { sideChrome: number; children: React.ReactNode }) {
  return <SideChromeContext.Provider value={sideChrome}>{children}</SideChromeContext.Provider>;
}

export function useContentDimensions(): { width: number; height: number; scale: number; fontScale: number } {
  const window = useWindowDimensions();
  const sideChrome = useContext(SideChromeContext);
  return useMemo(
    () => ({
      width: Math.max(0, window.width - sideChrome),
      height: window.height,
      scale: window.scale,
      fontScale: window.fontScale,
    }),
    [window.width, window.height, window.scale, window.fontScale, sideChrome],
  );
}

export function useLayoutClass(): LayoutClass {
  return layoutClassFor(useWindowDimensions().width);
}

export function useNavRail(): boolean {
  return usesNavRail(useWindowDimensions().width);
}
