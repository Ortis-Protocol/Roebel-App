/**
 * Live layout information for screens and components.
 *
 * Never read `Dimensions.get('window')` at module level: the value is frozen at launch and is
 * wrong after a fold / unfold, a rotation or a split-screen resize. Use these hooks instead.
 *
 *   useContentDimensions()  the space a screen really has: the window minus the navigation rail,
 *                           capped to the page column, or the pane / panel / sheet it sits in
 *                           (whatever the nearest ContentFrame says). Same shape as
 *                           useWindowDimensions, so it is a drop-in for card widths, paging and
 *                           grids. Only a full-window overlay (a plain Modal) reads the window.
 *   useLayoutClass()        compact / medium / expanded, from the window width.
 *   useFitHeight(h)         a tall fixed block's height, shrunk on a short window (a Flip's cover
 *                           screen, split-screen); `h` everywhere else.
 *   useNavRail()            true where the main navigation is the left rail: no bottom bar is
 *                           drawn then, and hosts reserve no space for one.
 */
import React, { createContext, useContext, useMemo } from 'react';
import { useWindowDimensions } from 'react-native';
import { fitHeight, isShortWindow, layoutClassFor, usesNavRail, type LayoutClass } from './layout-class';

/** Width of the content area this subtree is laid out in; null = the whole window. */
const ContentWidthContext = createContext<number | null>(null);

/**
 * Declares the width the content inside really has, so width math in there stays right:
 *   width       an explicit width (a centred page column, a pane, a side panel, a sheet)
 *   sideChrome  the window minus chrome beside the content (the navigation rail)
 *   neither     back to the whole window
 */
export function ContentFrame({
  width,
  sideChrome,
  children,
}: {
  width?: number;
  sideChrome?: number;
  children: React.ReactNode;
}) {
  const windowWidth = useWindowDimensions().width;
  const value = width ?? (sideChrome ? Math.max(0, windowWidth - sideChrome) : null);
  return <ContentWidthContext.Provider value={value}>{children}</ContentWidthContext.Provider>;
}

export function useContentDimensions(): { width: number; height: number; scale: number; fontScale: number } {
  const window = useWindowDimensions();
  const contentWidth = useContext(ContentWidthContext);
  return useMemo(
    () => ({
      width: contentWidth ?? window.width,
      height: window.height,
      scale: window.scale,
      fontScale: window.fontScale,
    }),
    [window.width, window.height, window.scale, window.fontScale, contentWidth],
  );
}

export function useLayoutClass(): LayoutClass {
  return layoutClassFor(useWindowDimensions().width);
}

export function useNavRail(): boolean {
  return usesNavRail(useWindowDimensions().width);
}

export function useShortWindow(): boolean {
  return isShortWindow(useWindowDimensions().height);
}

export function useFitHeight(preferred: number, share?: number, floor?: number): number {
  return fitHeight(preferred, useWindowDimensions().height, share, floor);
}
