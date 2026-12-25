import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useActiveAccount } from 'thirdweb/react';
import EventChatSubHeader from '@/components/event-chat/EventChatSubHeader';
import { ChatSheetsProvider, useChatSheets } from '@/components/chat/ChatSheetsProvider';
import { chatFont, useChatTokens } from '@/components/chat/tokens';
import UserAvatarWithFrame from '@/components/UserAvatarWithFrame';
import { useSnackbar } from '@/context/SnackbarContext';
import { eventChatErrorText, fetchPeople, removePerson } from '@/lib/event-chat/api';
import type { EventChatPerson } from '@/lib/event-chat/types';
import type { SigningAccount } from '@/lib/signed-request';
import Skeleton from '@/components/ui/Skeleton';

export default function EventChatPeopleScreen() {
  return (
    <ChatSheetsProvider>
      <Stack.Screen options={{ headerShown: false }} />
      <EventChatPeople />
    </ChatSheetsProvider>
  );
}

/** Who is in the event chat. The organiser can remove people here (the server checks the role). */
function EventChatPeople() {
  const { id, organiser } = useLocalSearchParams<{ id: string; organiser?: string }>();
  const account = useActiveAccount() as SigningAccount | undefined;
  const t = useChatTokens();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { confirm } = useChatSheets();
  const { showSnackbar } = useSnackbar();
  const [people, setPeople] = useState<EventChatPerson[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!account) return;
    try {
      setPeople((await fetchPeople(account, id)).people);
    } catch (err) {
      setError(eventChatErrorText(err));
    }
  }, [account, id]);

  useEffect(() => {
    void load();
  }, [load]);

  const remove = async (p: EventChatPerson) => {
    const ok = await confirm({
      title: `${p.name} entfernen?`,
      message: 'Die Person kann den Chat nicht mehr lesen und nicht wieder beitreten.',
      confirmLabel: 'Entfernen',
      destructive: true,
    });
    if (!ok || !account) return;
    try {
      await removePerson(account, id, p.member_id);
      setPeople((all) => all?.filter((x) => x.member_id !== p.member_id) ?? null);
    } catch (err) {
      showSnackbar({ message: eventChatErrorText(err) });
    }
  };

  return (
    <View style={[styles.fill, { backgroundColor: t.background }]}>
      <EventChatSubHeader title="Personen" />
      {!people ? (
        error ? (
          <Text style={[styles.empty, { color: t.textSecondary }]}>{error}</Text>
        ) : (
          <View style={styles.skeletonList} accessibilityLabel="Personen werden geladen">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <View key={i} style={styles.row}>
                <Skeleton width={44} height={44} radius={22} />
                <Skeleton width={`${40 + ((i * 17) % 30)}%`} height={14} />
              </View>
            ))}
          </View>
        )
      ) : (
        <FlatList
          data={people}
          keyExtractor={(p) => p.member_id}
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
          renderItem={({ item: p }) => (
            <View style={styles.row}>
              <Pressable
                style={({ pressed }) => [styles.person, pressed && styles.pressed]}
                disabled={!p.username}
                onPress={() => router.push({ pathname: '/user/[username]', params: { username: p.username! } })}
                accessibilityRole="button"
              >
                <UserAvatarWithFrame size={44} uri={p.avatar_url} fallbackInitial={p.name[0]?.toUpperCase()} frameAssetUrl={null} />
                <View style={styles.fill}>
                  <Text style={[styles.name, { color: t.textPrimary }]} numberOfLines={1}>{p.me ? `${p.name} (du)` : p.name}</Text>
                  {p.organiser ? <Text style={[styles.role, { color: t.textSecondary }]}>Veranstalter</Text> : null}
                </View>
              </Pressable>
              {organiser === '1' && !p.organiser && !p.me ? (
                <Pressable onPress={() => void remove(p)} hitSlop={12} accessibilityRole="button" accessibilityLabel={`${p.name} entfernen`}>
                  <Feather name="user-x" size={20} color={t.textSecondary} />
                </Pressable>
              ) : null}
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  skeletonList: { paddingTop: 12, gap: 16 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, gap: 12 },
  person: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 },
  pressed: { opacity: 0.6 },
  name: { fontFamily: chatFont.medium, fontSize: 17 },
  role: { fontFamily: chatFont.regular, fontSize: 14, marginTop: 2 },
  empty: { fontFamily: chatFont.regular, fontSize: 16, textAlign: 'center', marginTop: 48, paddingHorizontal: 32 },
});
