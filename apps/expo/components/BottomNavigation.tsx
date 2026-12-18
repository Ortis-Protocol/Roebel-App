import React, { useEffect } from 'react';
import { View, Pressable, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/context/ThemeContext';
import { useExploreDot } from '@/context/ExploreDotContext';
import GlassSurface from '@/components/GlassSurface';
import { fontFamily } from '@/constants/theme';
import GlassTabBar from '@/components/navigation/GlassTabBar';
import { useNavBarStyle } from '@/lib/nav-bar-style';
import { useIsFocused, usePathname } from 'expo-router';
import { goToTab, tabSwitchAction } from '@/lib/navigation/goToTab';
import { arriveTab, pressTab, usePendingTab } from '@/lib/navigation/tab-selection';

import { bottomNavItems } from '@/components/navigation/tab-items';
import { useShellTabs } from '@/lib/navigation/useShellTabs';
import { tabDots } from '@/lib/navigation/tab-dots';
import { useAssistantUnread } from '@/lib/chat/assistant-unread';
import { useMessaging } from '@/context/MessagingContext';
import { useEventChatInbox } from '@/lib/event-chat/inbox-store';
import { useAccount } from '@/context/AccountContext';
import { isOrgAccount } from '@/lib/types';
import type { MainTab } from '@/lib/navigation/goToTab';

export type TabKey = MainTab;

// Content height only — the rendered bar adds Math.max(insets.bottom, 8) bottom padding, so on home-indicator devices the total is taller.
export const BOTTOM_NAV_HEIGHT = 78;

const ICON_SIZE = 24;

type Props = {
  activeTab: TabKey;
  /**
   * Re-tap of the tab whose section is already on screen. Switching sections is handled here via
   * goToTab() so the stack never grows (hosts must not navigate themselves).
   */
  onTabPress?: (tab: TabKey) => void;
  /** Skip the solid fill — for hosts that paint their own (glass) surface. */
  transparent?: boolean;
  /**
   * Self-contained frosted-glass background (systemChromeMaterial + top
   * hairline). The HOST SCREEN must wrap its scrollable content in
   * <GlassBackdrop> or Android falls back to the tinted fill.
   */
  glass?: boolean;
  /** Glass pill only: the fade behind it (default on; off where a composer sits above the bar). */
  scrim?: boolean;
  /** Colour the fade ends in, when the page is not on `colors.background`. */
  scrimColor?: string;
  /** Glass pill only: the host's scroll latch; the pill shrinks while it is false. */
  expanded?: { readonly value: boolean };
};

export default function BottomNavigation({ activeTab, onTabPress, transparent = false, glass = false, scrim = true, scrimColor, expanded }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { visible: exploreDotVisible, dismiss: dismissExploreDot } = useExploreDot();
  const navStyle = useNavBarStyle();
  const shellTabs = useShellTabs();
  const { activeAccount } = useAccount();
  const TABS = bottomNavItems(shellTabs, { org: isOrgAccount(activeAccount) });

  // Optimistic selection shared by every bar (lib/navigation/tab-selection): a pressed tab shows as
  // selected at once, on this bar and on the one the switch reveals.
  const pending = usePendingTab();
  const focused = useIsFocused();
  const shownTab: TabKey = pending && TABS.some((t) => t.key === pending) ? pending : activeTab;
  useEffect(() => {
    if (focused) arriveTab(activeTab);
  }, [focused, activeTab]);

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
  const dotColor = (key: TabKey) =>
    dots[key] === 'alert' ? colors.error : dots[key] === 'brand' ? colors.primary : undefined;

  const activeColor = colors.textPrimary;
  const inactiveColor = colors.textPrimary;

  const pathname = usePathname();
  const handlePress = (key: TabKey) => {
    Haptics.selectionAsync().catch(() => {});
    if (key === 'explore' && exploreDotVisible) {
      dismissExploreDot();
    }
    if (tabSwitchAction(key, pathname) === 'none') {
      onTabPress?.(key);
      return;
    }
    pressTab(key);
    // One frame for the bar to paint its new state before the (heavier) screen switch renders;
    // the glass highlight is already sliding on the UI thread.
    requestAnimationFrame(() => goToTab(key, pathname));
  };

  if (navStyle === 'glass') {
    // Floating pill; draws its own glass, so `transparent`/`glass` do not apply.
    // Its footprint stays within BOTTOM_NAV_HEIGHT + insets.bottom (see
    // lib/glass-tab-geometry), so hosts keep their existing content padding.
    return (
      <GlassTabBar
        tabs={TABS.map((t) => ({ ...t, dotColor: dotColor(t.key) }))}
        activeKey={shownTab}
        onTabPress={handlePress}
        scrim={scrim}
        scrimColor={scrimColor}
        follow={focused || pending != null}
        focused={focused}
        expanded={expanded}
      />
    );
  }

  return (
    <View
      style={[
        styles.container,
        !transparent && !glass && { backgroundColor: colors.background },
        { paddingBottom: Math.max(insets.bottom, 8) },
      ]}
    >
      {glass && <GlassSurface edge="top" androidExperimentalBlur />}
      <View style={styles.tabsContainer}>
        {TABS.map((tab) => {
          const isActive = shownTab === tab.key;
          const tintColor = isActive ? activeColor : inactiveColor;
          const Icon = isActive ? tab.filled : tab.stroke;

          return (
            <Pressable
              key={tab.key}
              onPress={() => handlePress(tab.key)}
              style={({ pressed }) => [styles.tab, pressed && styles.tabPressed]}
              hitSlop={8}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={dots[tab.key] ? `${tab.label}, neu` : tab.label}
            >
              <View style={styles.iconBox}>
                <Icon width={ICON_SIZE} height={ICON_SIZE} color={tintColor} />
                {dotColor(tab.key) && (
                  <View
                    style={[
                      styles.dot,
                      {
                        backgroundColor: dotColor(tab.key),
                        borderColor: colors.background,
                      },
                    ]}
                  />
                )}
              </View>
              <Text
                numberOfLines={1}
                style={[styles.label, { color: tintColor }]}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingTop: 8,
  },
  tabsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  tab: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    // Equal slots: five sections must fit a 320 pt wide screen.
    flex: 1,
    minWidth: 0,
  },
  tabPressed: {
    opacity: 0.7,
  },
  iconBox: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    marginTop: 2,
    fontFamily: fontFamily.medium,
    fontSize: 11,
    lineHeight: 14,
  },
  dot: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 1,
  },
});
