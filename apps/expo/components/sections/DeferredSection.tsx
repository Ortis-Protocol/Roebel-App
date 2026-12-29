/**
 * First open of a main section, the Uber way: the very next frame shows the section's skeleton and
 * the bottom bar, and only then is the page built behind it. Before, the tap had to wait for the
 * whole page to load and render, and the skeleton came with it, too late (Max 2026-12-29).
 *
 * The page is rendered as a transition, so React can pause it: the bar keeps answering taps. A
 * section that is left again before its page was built does not build it.
 *
 * The page then shows the same skeleton in the same place (ScreenTransition) until its data is
 * there; both run on one clock (components/skeleton/Skeleton), so the change is not visible.
 */
import React, { startTransition, useEffect, useState, type ComponentType } from 'react';
import { useIsFocused } from 'expo-router';
import { loadSection } from './registry';
import type { MainTab } from '@/lib/navigation/goToTab';

export default function DeferredSection({ tab, shell }: { tab: MainTab; shell: React.ReactNode }) {
  const [loaded, setLoaded] = useState<{ Page: ComponentType } | null>(null);
  const focused = useIsFocused();
  const waiting = loaded === null && focused;

  useEffect(() => {
    if (!waiting) return undefined;
    // The first frame commits the shell, the second one has shown it.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const Page = loadSection(tab);
        startTransition(() => setLoaded({ Page }));
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [waiting, tab]);

  return loaded ? <loaded.Page /> : shell;
}
