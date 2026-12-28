import React, { useMemo } from 'react';
import { useNavRail } from '@/lib/layout/useLayoutClass';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import BottomNavigation from '@/components/BottomNavigation';
import { GlassBackdrop, GlassProvider } from '@/components/GlassSurface';
import { ChatProvider } from '@/context/ChatContext';
import { ChatSheetsProvider } from '@/components/chat/ChatSheetsProvider';
import { ChatHomeChromeContext } from '@/components/chat/ChatHomeChrome';
import ChatIndexScreen from '@/app/chat/index';
import MessagesScreen from '@/app/messages/index';
import { glassBarFootprint } from '@/lib/glass-tab-geometry';
import { useShellGuard } from '@/lib/navigation/useShellGuard';
import { useShellTabs } from '@/lib/navigation/useShellTabs';
import { useTheme } from '@/context/ThemeContext';
import { useNavHideStyle, useScrollChromeJs } from '@/hooks/useScrollChrome';

/**
 * "Chat" section. Where the bar has Suche (personal account), the agents live there and Chat is the
 * message inbox (same screen as /messages). In the org shell, without Suche, it stays the agent chat
 * with the direct chats in the same list (same screen as /chat).
 */
export default function ChatTab() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const rail = useNavRail();
  const allowed = useShellGuard('chat');
  const inboxOnly = useShellTabs().includes('search');
  // The bar slides away while the list scrolls down and returns on scroll up (like Austausch).
  const scroll = useScrollChromeJs();
  const navHideStyle = useNavHideStyle(scroll.visible);
  const chrome = useMemo(
    () => ({
      showBack: false,
      bottomExtra: rail ? 0 : glassBarFootprint(insets.bottom) - insets.bottom,
      onScroll: scroll.onScroll,
    }),
    [insets.bottom, scroll.onScroll, rail]
  );
  if (!allowed) return <View style={[styles.flex, { backgroundColor: colors.background }]} />;
  return (
    <GlassProvider>
      <View style={[styles.flex, { backgroundColor: colors.background }]}>
        {/* Blur target for the glass bar (Android samples it; iOS blurs natively). */}
        <GlassBackdrop style={styles.flex}>
          <ChatHomeChromeContext.Provider value={chrome}>
            {inboxOnly ? (
              <MessagesScreen />
            ) : (
              <ChatProvider>
                <ChatSheetsProvider>
                  <ChatIndexScreen />
                </ChatSheetsProvider>
              </ChatProvider>
            )}
          </ChatHomeChromeContext.Provider>
        </GlassBackdrop>
        <Animated.View style={[styles.nav, navHideStyle]} pointerEvents="box-none">
          <BottomNavigation activeTab="chat" glass expanded={scroll.visible} />
        </Animated.View>
      </View>
    </GlassProvider>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  nav: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
