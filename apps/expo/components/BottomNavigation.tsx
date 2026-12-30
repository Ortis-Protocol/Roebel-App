/**
 * The bottom bar as screens use it. On a detail page it is drawn right here. In a main section the
 * glass bar is drawn by the section's host instead, above the page, so that it survives the page
 * being replaced or held (components/navigation/SectionNav); this then only reports its props.
 */
import React, { useLayoutEffect } from 'react';
import { useGlassTarget } from '@/components/GlassSurface';
import BottomNavigationBar, { type BottomNavigationProps } from '@/components/navigation/BottomNavigationBar';
import { useSectionNav } from '@/components/navigation/SectionNav';
import { useNavBarStyle } from '@/lib/nav-bar-style';
import type { MainTab } from '@/lib/navigation/goToTab';
import { useNavReflection } from '@/lib/navigation/nav-reflection';

export type TabKey = MainTab;

// Content height only — the rendered bar adds Math.max(insets.bottom, 8) bottom padding, so on home-indicator devices the total is taller.
export const BOTTOM_NAV_HEIGHT = 78;

export default function BottomNavigation(props: BottomNavigationProps) {
  const report = useSectionNav();
  const hosted = useNavBarStyle() === 'glass' && report !== null;
  const glassTarget = useGlassTarget();
  const reflection = useNavReflection();

  // Every render: the host ignores a report that changes nothing. Before paint, so the bar never
  // shows a frame with the previous page's settings. No cleanup: the bar outlives the page.
  useLayoutEffect(() => {
    if (hosted) report({ props, glassTarget, reflection });
  });

  return hosted ? null : <BottomNavigationBar {...props} />;
}
