// Mitgliederbereich: an organisation's members-only Pinnwand and Termine. Only the team and active
// members get anything back from the server; nothing here is public, in the feed or on Nostr.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { FormInput, ListSkeleton } from '@/components/org/OrgUI';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useActiveAccount } from 'thirdweb/react';
import { useTheme } from '@/context/ThemeContext';
import BottomDrawer from '@/components/BottomDrawer';
import {
  addSpaceEvent, fetchSpace, localDateTimeToIso, postToSpace, removeSpaceItem, rsvpSpaceEvent,
  type SpaceData, type SpaceItem,
} from '@/lib/org-space';
import ChevronLeftIcon from '@/assets/icons/chevron-left.svg';
import { Feather } from '@expo/vector-icons';
import { isOrgChatEnabled } from '@/lib/supabase-app-settings';

const EMPTY_ILLUSTRATION = require('@/assets/illustration/membership-welcome.webp');
type Tab = 'posts' | 'events';
type EventForm = { title: string; date: string; time: string; location: string; body: string };
const EMPTY_EVENT: EventForm = { title: '', date: '', time: '', location: '', body: '' };

function when(iso: string): string {
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return 'gerade eben';
  if (mins < 60) return `vor ${mins} Min.`;
  if (mins < 24 * 60) return `vor ${Math.round(mins / 60)} Std.`;
  return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });
}

function eventWhen(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long' });
  const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return time === '00:00' ? day : `${day} · ${time} Uhr`;
}

export default function MemberSpaceScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const signer = useActiveAccount();
  const [chatOn, setChatOn] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void isOrgChatEnabled({ walletAddress: signer?.address }).then((on) => { if (!cancelled) setChatOn(on); });
    return () => { cancelled = true; };
  }, [signer?.address]);
  const [data, setData] = useState<SpaceData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>('posts');
  const [draft, setDraft] = useState('');
  const [posting, setPosting] = useState(false);
  const [eventForm, setEventForm] = useState<EventForm | null>(null);

  const load = useCallback(async () => {
    if (!signer || !id) return;
    const r = await fetchSpace(signer, id);
    if (!r.ok) { setError(r.message); return; }
    setError(null);
    setData(r.data);
  }, [signer, id]);

  useEffect(() => { void load(); }, [load]);
  const refresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const post = async () => {
    if (!signer || !id || !draft.trim()) return;
    setPosting(true);
    const r = await postToSpace(signer, id, draft);
    setPosting(false);
    if (!r.ok) { Alert.alert('Nicht gesendet', r.message); return; }
    setDraft('');
    await load();
  };

  const saveEvent = async () => {
    if (!signer || !id || !eventForm) return;
    const startsAt = localDateTimeToIso(eventForm.date, eventForm.time);
    if (!startsAt) { Alert.alert('Datum', 'Bitte Datum als TT.MM.JJJJ und Uhrzeit als HH:MM eingeben.'); return; }
    setPosting(true);
    const r = await addSpaceEvent(signer, id, { title: eventForm.title, body: eventForm.body, starts_at: startsAt, location: eventForm.location });
    setPosting(false);
    if (!r.ok) { Alert.alert('Nicht gespeichert', r.message); return; }
    setEventForm(null);
    setTab('events');
    await load();
  };

  const remove = (item: SpaceItem) =>
    Alert.alert(item.kind === 'event' ? 'Termin löschen?' : 'Beitrag löschen?', undefined, [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Löschen', style: 'destructive', onPress: async () => {
          if (!signer || !id) return;
          const r = await removeSpaceItem(signer, id, item.id);
          if (!r.ok) Alert.alert('Nicht möglich', r.message);
          await load();
        },
      },
    ]);

  const toggleGoing = async (item: SpaceItem) => {
    if (!signer || !id) return;
    const r = await rsvpSpaceEvent(signer, id, item.id, !item.i_am_going);
    if (!r.ok) { Alert.alert('Nicht möglich', r.message); return; }
    setData((d) => d && {
      ...d,
      events: d.events.map((e) => (e.id === item.id ? { ...e, going_count: r.data.going_count, i_am_going: r.data.i_am_going } : e)),
    });
  };

  const author = (item: SpaceItem) => (
    <View style={styles.authorRow}>
      {item.author.avatar
        ? <Image source={{ uri: item.author.avatar }} style={styles.avatar} />
        : <View style={[styles.avatar, { backgroundColor: colors.border }]} />}
      <Text style={[styles.authorName, { color: colors.textPrimary }]} numberOfLines={1}>{item.author.name}</Text>
      <Text style={[styles.meta, { color: colors.textTertiary }]}>{when(item.created_at)}</Text>
    </View>
  );

  const postCard = (item: SpaceItem) => (
    <Pressable key={item.id} onLongPress={item.can_remove ? () => remove(item) : undefined}
      style={[styles.card, { backgroundColor: colors.surface }]} accessibilityHint={item.can_remove ? 'Lange drücken zum Löschen' : undefined}>
      {author(item)}
      <Text style={[styles.body, { color: colors.textPrimary }]}>{item.body}</Text>
    </Pressable>
  );

  const eventCard = (item: SpaceItem) => (
    <Pressable key={item.id} onLongPress={item.can_remove ? () => remove(item) : undefined}
      style={[styles.card, { backgroundColor: colors.surface }]} accessibilityHint={item.can_remove ? 'Lange drücken zum Löschen' : undefined}>
      <Text style={[styles.eventDate, { color: colors.primary }]}>{eventWhen(item.starts_at as string)}</Text>
      <Text style={[styles.eventTitle, { color: colors.textPrimary }]}>{item.title}</Text>
      {item.location ? <Text style={[styles.meta, { color: colors.textSecondary }]}>{item.location}</Text> : null}
      {item.body ? <Text style={[styles.body, { color: colors.textPrimary }]}>{item.body}</Text> : null}
      <View style={styles.rsvpRow}>
        <Text style={[styles.meta, { color: colors.textSecondary }]}>
          {item.going_count ? `${item.going_count} ${item.going_count === 1 ? 'kommt' : 'kommen'}` : 'Noch keine Zusagen'}
        </Text>
        <Pressable onPress={() => void toggleGoing(item)} accessibilityRole="button" accessibilityState={{ selected: item.i_am_going }}
          style={[styles.rsvpBtn, item.i_am_going ? { backgroundColor: colors.textPrimary } : { borderColor: colors.border, borderWidth: 1 }]}>
          <Text style={[styles.rsvpText, { color: item.i_am_going ? colors.background : colors.textPrimary }]}>
            {item.i_am_going ? '✓ Ich komme' : 'Ich komme'}
          </Text>
        </Pressable>
      </View>
      {item.going_names?.length ? (
        <Text style={[styles.meta, { color: colors.textTertiary }]}>{item.going_names.join(', ')}</Text>
      ) : null}
    </Pressable>
  );

  const content = () => {
    if (error) {
      return (
        <View style={styles.emptyState}>
          <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>Nur für Mitglieder</Text>
          <Text style={[styles.empty, { color: colors.textSecondary }]}>{error}</Text>
        </View>
      );
    }
    if (!data) return <ListSkeleton rows={5} />;
    const list = tab === 'posts' ? data.posts : data.events;
    return (
      <>
        {tab === 'posts' ? (
          <View style={[styles.composer, { backgroundColor: colors.surface }]}>
            <FormInput
              value={draft}
              onChangeText={setDraft}
              placeholder="Schreib etwas an alle Mitglieder …"
              placeholderTextColor={colors.textTertiary}
              multiline
              maxLength={4000}
              style={[styles.composerInput, { color: colors.textPrimary }]}
            />
            {draft.trim() ? (
              <Pressable onPress={() => void post()} disabled={posting} accessibilityRole="button"
                style={[styles.sendBtn, { backgroundColor: colors.primary, opacity: posting ? 0.6 : 1 }]}>
                {posting ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={[styles.sendText, { color: colors.onPrimary }]}>Posten</Text>}
              </Pressable>
            ) : null}
          </View>
        ) : data.role === 'team' ? (
          <Pressable onPress={() => setEventForm(EMPTY_EVENT)} accessibilityRole="button"
            style={[styles.addEvent, { borderColor: colors.border }]}>
            <Text style={[styles.sendText, { color: colors.textPrimary }]}>+ Termin anlegen</Text>
          </Pressable>
        ) : null}
        {list.length ? list.map((i) => (i.kind === 'event' ? eventCard(i) : postCard(i))) : (
          <View style={styles.emptyState}>
            <Image source={EMPTY_ILLUSTRATION} style={styles.emptyImage} contentFit="contain" />
            <Text style={[styles.empty, { color: colors.textSecondary }]}>
              {tab === 'posts' ? 'Noch nichts auf der Pinnwand. Schreib den ersten Beitrag.' : 'Keine anstehenden Termine.'}
            </Text>
          </View>
        )}
      </>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} hitSlop={8} accessibilityRole="button" accessibilityLabel="Zurück" style={styles.back}>
          <ChevronLeftIcon width={24} height={24} color={colors.textPrimary} />
        </Pressable>
        <View style={styles.headerText}>
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Mitgliederbereich</Text>
          {data ? <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>{`🔒 ${data.org_name} · nur für Mitglieder`}</Text> : null}
        </View>
        {data && chatOn ? (
          <Pressable
            onPress={() => router.push({ pathname: '/event/[id]/chat', params: { id: `org-${id}` } } as never)}
            hitSlop={8} accessibilityRole="button" accessibilityLabel="Gruppenchat" style={styles.back}
          >
            <Feather name="message-circle" size={22} color={colors.textPrimary} />
          </Pressable>
        ) : (
          <View style={styles.back} />
        )}
      </View>
      {data ? (
        <View style={styles.tabs}>
          {(['posts', 'events'] as const).map((t) => (
            <Pressable key={t} onPress={() => setTab(t)} accessibilityRole="tab" accessibilityState={{ selected: tab === t }}
              style={[styles.tab, { backgroundColor: tab === t ? colors.textPrimary : colors.surface }]}>
              <Text style={[styles.tabText, { color: tab === t ? colors.background : colors.textPrimary }]}>
                {t === 'posts' ? 'Pinnwand' : `Termine${data.events.length ? ` (${data.events.length})` : ''}`}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <ScrollView
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} />}
      >
        {content()}
      </ScrollView>

      <BottomDrawer visible={eventForm !== null} onClose={() => setEventForm(null)} keyboardAware>
        {eventForm ? (
          <View style={styles.sheet}>
            <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>Termin für Mitglieder</Text>
            <FormInput value={eventForm.title} onChangeText={(t) => setEventForm({ ...eventForm, title: t })}
              placeholder="z. B. Mitgliederversammlung" placeholderTextColor={colors.textTertiary} maxLength={120}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]} />
            <View style={styles.row}>
              <FormInput value={eventForm.date} onChangeText={(t) => setEventForm({ ...eventForm, date: t })}
                placeholder="TT.MM.JJJJ" placeholderTextColor={colors.textTertiary} keyboardType="numbers-and-punctuation" maxLength={10}
                style={[styles.input, styles.half, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]} />
              <FormInput value={eventForm.time} onChangeText={(t) => setEventForm({ ...eventForm, time: t })}
                placeholder="HH:MM" placeholderTextColor={colors.textTertiary} keyboardType="numbers-and-punctuation" maxLength={5}
                style={[styles.input, styles.half, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]} />
            </View>
            <FormInput value={eventForm.location} onChangeText={(t) => setEventForm({ ...eventForm, location: t })}
              placeholder="Ort (optional)" placeholderTextColor={colors.textTertiary} maxLength={200}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]} />
            <FormInput value={eventForm.body} onChangeText={(t) => setEventForm({ ...eventForm, body: t })}
              placeholder="Details (optional)" placeholderTextColor={colors.textTertiary} maxLength={4000} multiline
              style={[styles.input, styles.multiline, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]} />
            <Text style={[styles.meta, { color: colors.textTertiary }]}>Nur Mitglieder sehen den Termin. Sie bekommen eine Nachricht ohne Inhalt.</Text>
            <Pressable onPress={() => void saveEvent()} disabled={posting} accessibilityRole="button"
              style={[styles.saveBtn, { backgroundColor: colors.primary, opacity: posting ? 0.6 : 1 }]}>
              {posting ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={[styles.sendText, { color: colors.onPrimary }]}>Termin anlegen</Text>}
            </Pressable>
          </View>
        ) : null}
      </BottomDrawer>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  back: { width: 40 },
  headerText: { flex: 1, alignItems: 'center' },
  headerTitle: { fontSize: 18, fontFamily: 'MonaSansSemiCondensed-Bold' },
  tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  tab: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  tabText: { fontSize: 14, fontFamily: 'MonaSans-SemiBold' },
  list: { paddingHorizontal: 16, paddingBottom: 40, gap: 10 },
  loader: { marginTop: 40 },
  composer: { borderRadius: 16, padding: 12, gap: 8 },
  composerInput: { minHeight: 44, fontSize: 15, fontFamily: 'MonaSans-Regular', textAlignVertical: 'top' },
  sendBtn: { alignSelf: 'flex-end', borderRadius: 999, paddingHorizontal: 18, paddingVertical: 9 },
  sendText: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  addEvent: { borderRadius: 999, borderWidth: 1, paddingVertical: 12, alignItems: 'center' },
  card: { borderRadius: 16, padding: 14, gap: 8 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  avatar: { width: 28, height: 28, borderRadius: 14 },
  authorName: { flexShrink: 1, fontSize: 14, fontFamily: 'MonaSans-SemiBold' },
  meta: { fontSize: 13, fontFamily: 'MonaSans-Regular' },
  body: { fontSize: 15, lineHeight: 22, fontFamily: 'MonaSans-Regular' },
  eventDate: { fontSize: 13, fontFamily: 'MonaSans-SemiBold' },
  eventTitle: { fontSize: 17, fontFamily: 'MonaSans-SemiBold' },
  rsvpRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  rsvpBtn: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  rsvpText: { fontSize: 14, fontFamily: 'MonaSans-SemiBold' },
  emptyState: { alignItems: 'center', paddingTop: 24, paddingHorizontal: 16, gap: 8 },
  emptyImage: { width: 160, height: 160 },
  emptyTitle: { fontSize: 18, fontFamily: 'MonaSansSemiCondensed-Bold' },
  empty: { fontSize: 15, lineHeight: 21, textAlign: 'center', fontFamily: 'MonaSans-Regular' },
  sheet: { padding: 20, gap: 10 },
  sheetTitle: { fontSize: 20, marginBottom: 4, fontFamily: 'MonaSansSemiCondensed-Bold' },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, fontFamily: 'MonaSans-Regular' },
  multiline: { minHeight: 90, textAlignVertical: 'top' },
  row: { flexDirection: 'row', gap: 8 },
  half: { flex: 1 },
  saveBtn: { borderRadius: 999, paddingVertical: 14, alignItems: 'center', marginTop: 4 },
});
