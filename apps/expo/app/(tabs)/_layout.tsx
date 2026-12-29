import React, { useCallback, useEffect } from 'react';
import { BackHandler, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Tabs, useFocusEffect, usePathname } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { useAccount } from '@/context/AccountContext';
import { goToTab, tabForPath, type MainTab } from '@/lib/navigation/goToTab';
import { startTabFor } from '@/lib/navigation/start-tab';
import { useAssistantUnreadWatcher } from '@/lib/chat/assistant-unread';
import { useShellTabs } from '@/lib/navigation/useShellTabs';
import { warmSectionCode } from '@/components/sections/registry';
import FreezeHidden from '@/components/navigation/FreezeHidden';
import SectionNavHost from '@/components/navigation/SectionNav';
import NavRail from '@/components/navigation/NavRail';
import PageFrame from '@/components/layout/PageFrame';
import { tabPageMaxWidth } from '@/lib/layout/page-width';
import { ContentFrame } from '@/lib/layout/useLayoutClass';
import { navRailFootprint, usesNavRail } from '@/lib/layout/layout-class';

/** Route file → section. */
const TAB_OF_ROUTE: Record<string, MainTab> = {
  index: 'home',
  search: 'search',
  explore: 'explore',
  dashboard: 'dashboard',
  'chat-tab': 'chat',
  profile: 'profile',
};

/**
 * The main sections: Austausch (`/`), Suche (`/search`, the AI assistant), Erkunden (`/explore`), Dashboard (`/dashboard`), Chat
 * (`/chat-tab`), Profil (`/profile`). Which ones the bar shows depends on the active account
 * (lib/navigation/shell-tabs.ts). The group name is invisible in URLs, so every link keeps working.
 *
 * A tab navigator keeps each section MOUNTED once it has been opened (Max 2026-11-21: switching
 * felt slow). Before, the sections were plain stack routes: every switch to Erkunden / Profil
 * popped and re-created the screen (fetches, Skia cards, layout) and showed a skeleton each time.
 * Now the FIRST open of a section paints its skeleton at once and builds the page behind it
 * (components/sections/DeferredSection), and every later switch only reveals the screen that is
 * already there. Hidden sections are frozen (components/navigation/FreezeHidden), so they cost
 * nothing while out of sight.
 *
 * Deliberately no preloaded pages: the first open of a section must always show its skeleton (Max).
 * Only their CODE is loaded ahead, once the app is idle.
 *
 * The system tab bar is hidden: every section describes its own components/BottomNavigation, which
 * switches via lib/navigation/goToTab. The glass bar is drawn beside the page, outside the freeze
 * (components/navigation/SectionNav), so its selected pill never stops moving with the others.
 *
 * Wide windows (an unfolded Fold, a tablet — lib/layout/layout-class): the navigation is ONE rail
 * on the left, drawn here beside the sections; their bottom bars render nothing then. The
 * sections are narrower than the window by the rail, so width math inside them reads
 * useContentDimensions() (ContentFrame), never the window. The tree keeps its shape across a
 * fold / unfold, so no section remounts.
 *
 * Android Back between sections: from any section back to the start section (Erkunden,
 * lib/navigation/start-tab.ts), from the start section out of the app. The navigator itself
 * keeps no tab history (`backBehavior="none"`): its "initialRoute" was Austausch, so Back on
 * Erkunden used to land on the feed.
 */
export default function TabsLayout() {
  const { colors } = useTheme();
  const { activeAccount } = useAccount();
  const pathname = usePathname();
  useAssistantUnreadWatcher();
  const shellTabs = useShellTabs();
  useEffect(() => warmSectionCode(shellTabs), [shellTabs]);

  // Only while a section is on screen: a detail page on top handles Back itself.
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        const current = tabForPath(pathname);
        const start = startTabFor(activeAccount);
        if (!current || current === start) return false; // leave the app
        goToTab(start, pathname);
        return true;
      });
      return () => sub.remove();
    }, [pathname, activeAccount]),
  );

  const { width: windowWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const rail = usesNavRail(windowWidth);

  return (
    <View style={[styles.shell, { backgroundColor: colors.background }]}>
      {rail && <NavRail fallbackTab={startTabFor(activeAccount)} />}
      <View style={styles.sections}>
        <ContentFrame sideChrome={navRailFootprint(windowWidth, insets.left)}>
    <Tabs
      tabBar={() => null}
      backBehavior="none"
      // Wide windows: each section in its own centred column (lib/layout/page-width).
      screenLayout={({ route, children }) => (
        <PageFrame maxWidth={tabPageMaxWidth(route.name)}>
          <SectionNavHost tab={TAB_OF_ROUTE[route.name] ?? 'home'}>
            <FreezeHidden routeKey={route.key}>{children}</FreezeHidden>
          </SectionNavHost>
        </PageFrame>
      )}
      screenOptions={{
        headerShown: false,
        lazy: true,
        animation: 'none',
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="search" />
      <Tabs.Screen name="explore" />
      <Tabs.Screen name="dashboard" />
      <Tabs.Screen name="chat-tab" />
      <Tabs.Screen name="profile" />
    </Tabs>
        </ContentFrame>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1, flexDirection: 'row' },
  sections: { flex: 1 },
});
