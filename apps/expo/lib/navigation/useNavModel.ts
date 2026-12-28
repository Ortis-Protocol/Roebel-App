/**
 * What a main-navigation surface shows and does: the sections of the active account, the selected
 * one (optimistic, shared by every surface — see tab-selection), the dots, and the press handler.
 * Shared by the bottom bar (components/BottomNavigation) and the rail (components/navigation/NavRail).
 */
import * as Haptics from 'expo-haptics';
import { usePathname } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { useExploreDot } from '@/context/ExploreDotContext';
import { useMessaging } from '@/context/MessagingContext';
import { useAccount } from '@/context/AccountContext';
import { useEventChatInbox } from '@/lib/event-chat/inbox-store';
import { useAssistantUnread } from '@/lib/chat/assistant-unread';
import { isOrgAccount } from '@/lib/types';
import { bottomNavItems, type TabItem } from '@/components/navigation/tab-items';
import { goToTab, tabSwitchAction, type MainTab } from './goToTab';
import { playTabIcon } from './tab-icon-motion';
import { pressTab, usePendingTab } from './tab-selection';
import { tabDots, type TabDot } from './tab-dots';
import { useShellTabs } from './useShellTabs';

export type NavModel = {
  tabs: TabItem[];
  /** The tab shown as selected: a pressed tab at once, else the one on screen. */
  shownTab: MainTab;
  /** A tab was pressed and its section is not on screen yet. */
  pending: boolean;
  dots: Partial<Record<MainTab, TabDot>>;
  dotColor: (key: MainTab) => string | undefined;
  press: (key: MainTab) => void;
};

export function useNavModel(activeTab: MainTab, onRetap?: (tab: MainTab) => void): NavModel {
  const { colors } = useTheme();
  const { visible: exploreDotVisible, dismiss: dismissExploreDot } = useExploreDot();
  const shellTabs = useShellTabs();
  const { activeAccount } = useAccount();
  const tabs = bottomNavItems(shellTabs, { org: isOrgAccount(activeAccount) });

  // Optimistic selection shared by every bar (lib/navigation/tab-selection): a pressed tab shows as
  // selected at once, on this bar and on the one the switch reveals.
  const pending = usePendingTab();
  const shownTab: MainTab = pending && tabs.some((t) => t.key === pending) ? pending : activeTab;

  // Dots: "Neu" on Erkunden (brand colour), unread messages / assistant answers (red).
  const { unreadCount: unreadDms } = useMessaging();
  const { hasUnread: unreadEventChats } = useEventChatInbox();
  const unreadMessages = unreadDms + (unreadEventChats ? 1 : 0);
  const unreadAssistant = useAssistantUnread();
  const dots = tabDots({
    tabs: shellTabs,
    activeTab: shownTab,
    exploreNew: exploreDotVisible,
    unreadMessages,
    unreadAssistant,
  });
  const dotColor = (key: MainTab) =>
    dots[key] === 'alert' ? colors.error : dots[key] === 'brand' ? colors.primary : undefined;

  const pathname = usePathname();
  const press = (key: MainTab) => {
    // Re-taps play too: the icon answers every touch.
    playTabIcon(key);
    Haptics.selectionAsync().catch(() => {});
    if (key === 'explore' && exploreDotVisible) {
      dismissExploreDot();
    }
    if (tabSwitchAction(key, pathname) === 'none') {
      onRetap?.(key);
      return;
    }
    pressTab(key);
    // One frame for the bar to paint its new state before the (heavier) screen switch renders;
    // the glass highlight is already sliding on the UI thread.
    requestAnimationFrame(() => goToTab(key, pathname));
  };

  return { tabs, shownTab, pending: pending != null, dots, dotColor, press };
}
