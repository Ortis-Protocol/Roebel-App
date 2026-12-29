/**
 * The code of each main section, loaded on demand. Evaluating a section's modules takes a visible
 * moment on a phone, so a tab route never imports its page: it paints its shell first
 * (DeferredSection), and once the app is idle the remaining sections are loaded ahead
 * (warmSectionCode). Loading is not mounting: the first open still shows the skeleton.
 */
import type { ComponentType } from 'react';
import { runWhenIdle } from '@/lib/run-when-idle';
import type { MainTab } from '@/lib/navigation/goToTab';

/* eslint-disable @typescript-eslint/no-require-imports */
const LOADERS: Record<MainTab, () => ComponentType> = {
  home: () => require('@/components/feed/FeedHome').default,
  search: () => require('@/components/sections/SearchSection').default,
  explore: () => require('@/components/sections/ExploreSection').default,
  dashboard: () => require('@/components/sections/DashboardSection').default,
  chat: () => require('@/components/sections/ChatSection').default,
  profile: () => require('@/components/sections/ProfileSection').default,
};
/* eslint-enable @typescript-eslint/no-require-imports */

export function loadSection(tab: MainTab): ComponentType {
  return LOADERS[tab]();
}

/** Loads the sections one per idle moment, so no single pause is long. Returns a cancel function. */
export function warmSectionCode(tabs: readonly MainTab[], delayMs = 2500): () => void {
  let handle: { cancel: () => void } | null = null;
  const queue = [...tabs];
  const next = () => {
    const tab = queue.shift();
    if (!tab) return;
    handle = runWhenIdle(() => {
      loadSection(tab);
      next();
    }, 4000);
  };
  const timer = setTimeout(next, delayMs);
  return () => {
    clearTimeout(timer);
    handle?.cancel();
  };
}
