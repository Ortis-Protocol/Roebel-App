import React, { useCallback, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useAccount } from '@/context/AccountContext';
import { useChatActions, useChatBootstrap } from '@/context/ChatContext';
import { findDirectThread } from '@/lib/chat/inspiration';
import { chatSubmissions, type ChatSubmission, type ChatSubmissionKey } from '@/lib/chat/submissions';
import { usePlaceScope } from '@/lib/place-scope';
import { ROEBEL_AGS } from '@/lib/place-prefs';
import { chatFont, useChatTokens } from './tokens';

const ART: Partial<Record<ChatSubmissionKey, ImageSourcePropType>> = {
  event: require('../../assets/illustration/profile/04.png'),
  listing: require('../../assets/illustration/profile/05.png'),
  service: require('../../assets/illustration/profile/06.png'),
  'create-org': require('../../assets/illustration/profile/03.png'),
};

/** Name of the organisation the person is acting as, or null on a personal account. */
export function useActiveOrgName(): string | null {
  const { activeAccount } = useAccount();
  return activeAccount?.account_type === 'organisation' ? activeAccount.name ?? null : null;
}

/**
 * Starts a submission: opens the chat with the assistant and sends the starter, so the
 * assistant collects the details and shows the approval card. A kind without a starter, or a
 * chat that cannot open, leads to the form that kind had before.
 */
export function useStartSubmission() {
  const router = useRouter();
  const boot = useChatBootstrap();
  const { createThread } = useChatActions();
  const [busyKey, setBusyKey] = useState<ChatSubmissionKey | null>(null);
  const busy = useRef(false);
  const presetId = boot.presets[0]?.id;
  // The assistant's publishing tools still save under Röbel (see lib/assistant/starters.ts):
  // people with another home town get the form, which stores their own town.
  const publishesInRoebel = usePlaceScope().places[0]?.ags === ROEBEL_AGS;
  const threads = boot.threads;

  const start = useCallback(
    async (item: ChatSubmission, opts?: { replace?: boolean }) => {
      if (busy.current) return;
      const go = (href: Href) => (opts?.replace ? router.replace(href) : router.push(href));
      const form = (item.params ? { pathname: item.href, params: item.params } : item.href) as Href;
      if (!item.starter || !presetId || !publishesInRoebel) {
        go(form);
        return;
      }
      busy.current = true;
      setBusyKey(item.key);
      try {
        const existing = findDirectThread(threads, presetId);
        const threadId = existing ? existing.id : (await createThread([presetId])).thread.id;
        go({ pathname: '/chat/[threadId]', params: { threadId, prefill: item.starter, autoSend: '1' } } as unknown as Href);
      } catch {
        go(form);
      } finally {
        busy.current = false;
        setBusyKey(null);
      }
    },
    [router, presetId, threads, createThread, publishesInRoebel],
  );

  return { start, busyKey };
}

/** "Erstellen" row above the chats: what used to be the action tiles on the profile. */
export function SubmissionTiles() {
  const t = useChatTokens();
  const items = chatSubmissions(useActiveOrgName());
  const { start, busyKey } = useStartSubmission();

  return (
    <View style={styles.wrap}>
      <Text style={[styles.heading, { color: t.textSecondary }]}>Erstellen</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {items.map((item) => {
          const art = ART[item.key];
          return (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              accessibilityLabel={item.label.replace('\n', ' ')}
              accessibilityState={{ busy: busyKey === item.key }}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                start(item);
              }}
              style={({ pressed }) => [styles.tile, { opacity: pressed || busyKey === item.key ? 0.6 : 1 }]}
            >
              <View style={[styles.square, { backgroundColor: t.chipBackground }]}>
                {art ? (
                  <Image source={art} style={styles.art} resizeMode="contain" />
                ) : (
                  <Feather name="edit-3" size={26} color={t.textPrimary} />
                )}
              </View>
              <Text numberOfLines={2} style={[styles.label, { color: t.textPrimary }]}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingBottom: 12 },
  heading: { fontFamily: chatFont.medium, fontSize: 14, paddingHorizontal: 18, marginBottom: 10 },
  row: { paddingHorizontal: 12, gap: 4 },
  tile: { width: 92, alignItems: 'center', gap: 8 },
  square: { width: 64, height: 64, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  art: { width: 48, height: 48 },
  label: { fontFamily: chatFont.medium, fontSize: 12, lineHeight: 15, textAlign: 'center' },
});

export default SubmissionTiles;
