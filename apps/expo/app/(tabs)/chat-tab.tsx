import React, { useMemo, useState } from 'react';
import { ContentFrame, useContentDimensions, useLayoutClass, useNavRail } from '@/lib/layout/useLayoutClass';
import { LIST_PANE_WIDTH } from '@/lib/layout/page-width';
import { ChatPaneContext, EmbeddedChatContext } from '@/components/chat/ChatPane';
import ConversationScreen from '@/app/messages/[conversationId]';
import { fontFamily } from '@/constants/theme';
import { StyleSheet, Text, View } from 'react-native';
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
 *
 * Expanded windows (≥ 840 dp), inbox only: the list keeps a fixed pane on the left and a tapped
 * direct chat opens beside it (components/chat/ChatPane). Event and group chats still open as
 * their own page.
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
  // List + conversation side by side.
  const twoPane = useLayoutClass() === 'expanded' && inboxOnly;
  const { width: sectionWidth } = useContentDimensions();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const pane = useMemo(() => (twoPane ? { selectedId, open: setSelectedId } : null), [twoPane, selectedId]);
  const embedded = useMemo(() => (selectedId ? { conversationId: selectedId } : null), [selectedId]);
  if (!allowed) return <View style={[styles.flex, { backgroundColor: colors.background }]} />;
  return (
    <GlassProvider>
      <View style={[styles.flex, { backgroundColor: colors.background }]}>
        {/* Blur target for the glass bar (Android samples it; iOS blurs natively). */}
        <GlassBackdrop style={twoPane ? styles.panes : styles.flex}>
          <View style={twoPane ? [styles.listPane, { borderRightColor: colors.border }] : styles.flex}>
          <ContentFrame width={twoPane ? LIST_PANE_WIDTH : sectionWidth}>
          <ChatPaneContext.Provider value={pane}>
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
          </ChatPaneContext.Provider>
          </ContentFrame>
          </View>
          {twoPane && (
            <View style={styles.flex}>
              <ContentFrame width={Math.max(0, sectionWidth - LIST_PANE_WIDTH)}>
                {embedded ? (
                  <EmbeddedChatContext.Provider value={embedded}>
                    {/* A new chat is a new screen: no state of the last one carries over. */}
                    <ConversationScreen key={embedded.conversationId} />
                  </EmbeddedChatContext.Provider>
                ) : (
                  <View style={styles.emptyPane}>
                    <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>Wähle einen Chat</Text>
                    <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                      Deine Unterhaltung erscheint hier neben der Liste.
                    </Text>
                  </View>
                )}
              </ContentFrame>
            </View>
          )}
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
  panes: { flex: 1, flexDirection: 'row' },
  listPane: { width: LIST_PANE_WIDTH, borderRightWidth: StyleSheet.hairlineWidth },
  emptyPane: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 6 },
  emptyTitle: { fontFamily: fontFamily.semiBold, fontSize: 17 },
  emptyText: { fontFamily: fontFamily.regular, fontSize: 15, textAlign: 'center' },
  nav: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
