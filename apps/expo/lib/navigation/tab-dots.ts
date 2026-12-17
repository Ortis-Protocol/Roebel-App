import type { MainTab } from './goToTab';

/** 'alert' = something unread is waiting (red); 'brand' = a soft "new here" hint. */
export type TabDot = 'alert' | 'brand';

/**
 * Which sections carry a dot. The section on screen never shows an unread dot: the person is
 * already looking at it. Without a Suche section (org shell) the Chat section also holds the
 * agent threads, so their unread answers count there.
 */
export function tabDots(input: {
  tabs: MainTab[];
  activeTab: MainTab;
  exploreNew: boolean;
  unreadMessages: number;
  unreadAssistant: boolean;
}): Partial<Record<MainTab, TabDot>> {
  const dots: Partial<Record<MainTab, TabDot>> = {};
  const hasSearch = input.tabs.includes('search');
  if (input.exploreNew) dots.explore = 'brand';
  if (hasSearch && input.unreadAssistant) dots.search = 'alert';
  if (input.unreadMessages > 0 || (!hasSearch && input.unreadAssistant)) dots.chat = 'alert';
  if (input.activeTab === 'search' || input.activeTab === 'chat') delete dots[input.activeTab];
  return dots;
}
