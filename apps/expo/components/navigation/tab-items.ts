import type React from 'react';
import type { MainTab } from '@/lib/navigation/goToTab';
import HomeStroke from '@/assets/icons/bottom-nav/home.svg';
import DiscoverStroke from '@/assets/icons/bottom-nav/discover.svg';
import SearchStroke from '@/assets/icons/bottom-nav/search-spark.svg';
import DashboardStroke from '@/assets/icons/bottom-nav/dashboard.svg';
import ChatStroke from '@/assets/icons/bottom-nav/wechat.svg';
import UserStroke from '@/assets/icons/bottom-nav/user-circle.svg';
import OrgStroke from '@/assets/icons/bottom-nav/user-multiple.svg';
import { animatedTabIcon } from './AnimatedTabIcon';
import { CHAT_ART, DASHBOARD_ART, DISCOVER_ART, HOME_ART, ORG_ART, PROFILE_ART, SEARCH_ART } from './tab-icon-art';

// Selected icons: the filled artwork, with parts that move on tap.
const HomeFilled = animatedTabIcon('home', HOME_ART);
const SearchFilled = animatedTabIcon('search', SEARCH_ART);
const DiscoverFilled = animatedTabIcon('explore', DISCOVER_ART);
const DashboardFilled = animatedTabIcon('dashboard', DASHBOARD_ART);
const ChatFilled = animatedTabIcon('chat', CHAT_ART);
const UserFilled = animatedTabIcon('profile', PROFILE_ART);
const OrgFilled = animatedTabIcon('profile', ORG_ART);

type Icon = React.ComponentType<{ width: number; height: number; color: string }>;
export type TabItem = { key: MainTab; label: string; stroke: Icon; filled: Icon };

const ITEMS: Record<MainTab, Omit<TabItem, 'key'>> = {
  home: { label: 'Austausch', stroke: HomeStroke, filled: HomeFilled },
  search: { label: 'Suche', stroke: SearchStroke, filled: SearchFilled },
  explore: { label: 'Erkunden', stroke: DiscoverStroke, filled: DiscoverFilled },
  dashboard: { label: 'Dashboard', stroke: DashboardStroke, filled: DashboardFilled },
  chat: { label: 'Chat', stroke: ChatStroke, filled: ChatFilled },
  profile: { label: 'Profil', stroke: UserStroke, filled: UserFilled },
};

/** Bar items for the given shell, in shell order. Org accounts get the group icon on Profil. */
export function bottomNavItems(tabs: MainTab[], opts: { org?: boolean } = {}): TabItem[] {
  return tabs.map((key) =>
    key === 'profile' && opts.org
      ? { key, label: 'Profil', stroke: OrgStroke, filled: OrgFilled }
      : { key, ...ITEMS[key] }
  );
}
