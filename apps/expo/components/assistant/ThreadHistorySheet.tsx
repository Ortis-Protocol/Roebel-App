import React, { useCallback, useEffect, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import BottomSheet, { BottomSheetBackdrop, BottomSheetFlatList } from '@gorhom/bottom-sheet';
import { Feather } from '@expo/vector-icons';
import { useSheetStageIndexLink } from '@/components/ui/SheetStage';
import { StageSheetModal } from '@/components/chat/StageSheetModal';
import { ChatListRow, chatFont, formatListTime, useChatTokens } from '@/components/chat';
import { threadTitle } from '@/lib/chat/format';
import type { ChatThread } from '@/lib/chat/types';

/** Earlier chats of the Suche section. Mount it only while it is open. */
export function ThreadHistorySheet({
  threads,
  onSelect,
  onOpenAgents,
  onClose,
}: {
  threads: ChatThread[];
  onSelect: (threadId: string) => void;
  /** Opens the full agent area (own agents, library, memory). */
  onOpenAgents: () => void;
  onClose: () => void;
}) {
  const t = useChatTokens();
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const snapPoints = useMemo(() => [Math.round(win.height * 0.8)], [win.height]);

  // The page shrinks behind the sheet (sheet stage); the stage owns the dim.
  const { animatedIndex, hasStage } = useSheetStageIndexLink();
  useEffect(() => () => animatedIndex.set(-1), [animatedIndex]);
  const backdrop = useCallback(
    (props: React.ComponentProps<typeof BottomSheetBackdrop>) => (
      <BottomSheetBackdrop
        {...props}
        appearsOnIndex={0}
        disappearsOnIndex={-1}
        opacity={hasStage ? 0 : 0.25}
        pressBehavior="close"
      />
    ),
    [hasStage]
  );

  return (
    <StageSheetModal onRequestClose={onClose}>
      <BottomSheet
        index={0}
        animatedIndex={animatedIndex}
        snapPoints={snapPoints}
        enableDynamicSizing={false}
        enablePanDownToClose
        onClose={onClose}
        backdropComponent={backdrop}
        backgroundStyle={{ backgroundColor: t.sheetBackground, borderRadius: 28 }}
        handleIndicatorStyle={[styles.handle, { backgroundColor: t.textTertiary }]}
      >
        <Text style={[styles.title, { color: t.textPrimary }]}>Verlauf</Text>
        <BottomSheetFlatList
          data={threads}
          keyExtractor={(th: ChatThread) => th.id}
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
          ListHeaderComponent={
            <Pressable
              accessibilityRole="button"
              onPress={onOpenAgents}
              style={({ pressed }) => [styles.agents, pressed ? { backgroundColor: t.chipBackground } : null]}
            >
              <Feather name="users" size={20} color={t.icon} />
              <Text style={[styles.agentsText, { color: t.textPrimary }]}>Agenten, Bibliothek und Gedächtnis</Text>
              <Feather name="chevron-right" size={20} color={t.textTertiary} />
            </Pressable>
          }
          renderItem={({ item }: { item: ChatThread }) => (
            <ChatListRow
              title={threadTitle(item)}
              topic={item.topic}
              time={item.lastMessageAt ? formatListTime(item.lastMessageAt) : ''}
              preview={item.lastMessagePreview}
              avatars={item.bots.map((b) => b.avatar)}
              names={item.bots.map((b) => b.name)}
              online={item.hasActiveRoutine}
              unread={item.unread}
              onPress={() => onSelect(item.id)}
            />
          )}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={[styles.emptyText, { color: t.textSecondary }]}>
                Noch keine Chats. Deine Fragen erscheinen hier.
              </Text>
            </View>
          }
        />
      </BottomSheet>
    </StageSheetModal>
  );
}

const styles = StyleSheet.create({
  handle: { width: 36, height: 5 },
  title: { fontFamily: chatFont.semiBold, fontSize: 20, textAlign: 'center', marginTop: 4, marginBottom: 8 },
  agents: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 23, minHeight: 52 },
  agentsText: { flex: 1, fontFamily: chatFont.medium, fontSize: 16 },
  empty: { paddingTop: 48, paddingHorizontal: 40 },
  emptyText: { fontFamily: chatFont.regular, fontSize: 16, lineHeight: 22, textAlign: 'center' },
});
