/**
 * Settings → Verbundene Apps → what one app wrote.
 *
 * Shows everything the app wrote in the member's name and deletes single
 * entries. Removing the app together with all of it lives here too, under the
 * list, so nobody deletes everything without having seen what that is.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import ChevronLeftIcon from '@/assets/icons/chevron-left.svg';
import { type NostrIdentity, loadStoredIdentity } from '@/lib/nostr/identity';
import { roebelRelayPort } from '@/lib/nostr/publish';
import { type AppEntry, deleteAppEntry, formatDayTime, loadAppEntries, mergeEntries } from '@/lib/nostr/app-keys/entries';
import { type GrantRow, loadGrants, removeGrant } from '@/lib/nostr/app-keys/grants';

const unixNow = () => Math.floor(Date.now() / 1000);
const FAILED = { ok: false, message: '' };

type State =
  | { name: 'loading' }
  | { name: 'error' }
  | { name: 'missing' }
  | { name: 'ready'; identity: NostrIdentity; grant: GrantRow };

export default function AppEntriesScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { app } = useLocalSearchParams<{ app?: string }>();

  const [state, setState] = useState<State>({ name: 'loading' });
  const [entries, setEntries] = useState<AppEntry[]>([]);
  const [older, setOlder] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const mounted = useRef(true);

  const load = useCallback(async () => {
    setState({ name: 'loading' });
    try {
      const identity = await loadStoredIdentity();
      if (!identity || !app) {
        if (mounted.current) setState({ name: 'missing' });
        return;
      }
      const relay = roebelRelayPort();
      const [grants, page] = await Promise.all([
        loadGrants(identity.publicKey, relay, unixNow()),
        loadAppEntries(identity.publicKey, app, relay),
      ]);
      if (!mounted.current) return;
      const grant = grants.find((g) => g.appKey === app);
      setEntries(page.entries);
      setOlder(page.older);
      setState(grant ? { name: 'ready', identity, grant } : { name: 'missing' });
    } catch {
      if (mounted.current) setState({ name: 'error' });
    }
  }, [app]);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  const loadMore = async () => {
    if (state.name !== 'ready' || older === null || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await loadAppEntries(state.identity.publicKey, state.grant.appKey, roebelRelayPort(), older);
      if (!mounted.current) return;
      setEntries((shown) => mergeEntries(shown, page.entries));
      setOlder(page.older);
    } catch {
      if (mounted.current) setNotice('Ältere Einträge konnten nicht geladen werden. Bitte später erneut versuchen.');
    } finally {
      if (mounted.current) setLoadingMore(false);
    }
  };

  const onDelete = (entry: AppEntry) => {
    if (state.name !== 'ready') return;
    const { identity } = state;
    Alert.alert(
      `${entry.label} löschen?`,
      'Der Eintrag wird auf dem Röbeler Server gelöscht. Andere, die ihn schon geladen haben, können ihn behalten. Das lässt sich nicht rückgängig machen.',
      [
        { text: 'Abbrechen', style: 'cancel' },
        {
          text: 'Löschen',
          style: 'destructive',
          onPress: async () => {
            setBusyId(entry.id);
            const done = await deleteAppEntry(identity.secretKey, entry.id, roebelRelayPort()).catch(() => FAILED);
            if (!mounted.current) return;
            setBusyId(null);
            if (done.ok) setEntries((shown) => shown.filter((e) => e.id !== entry.id));
            setNotice(
              done.ok
                ? 'Gelöscht. Bis der Eintrag überall verschwunden ist, kann es ein paar Minuten dauern.'
                : 'Das hat nicht geklappt. Bitte später erneut versuchen.',
            );
          },
        },
      ],
    );
  };

  const onRemoveAll = () => {
    if (state.name !== 'ready') return;
    const { identity, grant } = state;
    Alert.alert(
      'App entfernen und alles löschen?',
      `Alles, was ${grant.name ?? 'diese App'} in deinem Namen geschrieben hat, wird auf dem Röbeler Server gelöscht. Andere, die es schon geladen haben, können es behalten. Das lässt sich nicht rückgängig machen.`,
      [
        { text: 'Abbrechen', style: 'cancel' },
        {
          text: 'Entfernen und alles löschen',
          style: 'destructive',
          onPress: async () => {
            setRemoving(true);
            const done = await removeGrant(identity.secretKey, grant.appKey, roebelRelayPort(), unixNow()).catch(() => FAILED);
            if (!mounted.current) return;
            setRemoving(false);
            if (done.ok) router.back();
            else setNotice('Das hat nicht geklappt. Bitte später erneut versuchen.');
          },
        },
      ],
    );
  };

  const textButton = (label: string, onPress: () => void, color: string) => (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" style={styles.textButton}>
      <Text style={[styles.textButtonLabel, { color }]}>{label}</Text>
    </Pressable>
  );

  const renderEntry = ({ item }: { item: AppEntry }) => (
    <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface }]}>
      <Text style={[styles.sub, { color: colors.textSecondary }]}>{`${item.label} · ${formatDayTime(item.createdAt)}`}</Text>
      {item.text ? <Text style={[styles.text, { color: colors.textPrimary }]} numberOfLines={6}>{item.text}</Text> : null}
      {item.target ? <Text style={[styles.sub, { color: colors.textSecondary }]} numberOfLines={2}>{`Zu: „${item.target}“`}</Text> : null}
      <View style={styles.action}>
        {busyId === item.id ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <Pressable
            onPress={() => onDelete(item)}
            disabled={busyId !== null || removing}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`${item.label} vom ${formatDayTime(item.createdAt)} löschen`}
            style={styles.textButton}
          >
            <Text style={[styles.textButtonLabel, { color: colors.error }]}>Löschen</Text>
          </Pressable>
        )}
      </View>
    </View>
  );

  const ready = state.name === 'ready' ? state : null;
  let content: React.ReactNode;
  if (state.name === 'loading') {
    content = <ActivityIndicator style={styles.loader} color={colors.primary} />;
  } else if (!ready) {
    content = (
      <View style={styles.list}>
        <Text style={[styles.text, { color: colors.textSecondary }]}>
          {state.name === 'error' ? 'Die Liste konnte nicht geladen werden.' : 'Diese App ist nicht mehr verbunden.'}
        </Text>
        {state.name === 'error' ? textButton('Erneut versuchen', () => void load(), colors.primary) : null}
      </View>
    );
  } else {
    content = (
      <FlatList
        data={entries}
        keyExtractor={(e) => e.id}
        renderItem={renderEntry}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.intro}>
            <Text style={[styles.text, { color: colors.textSecondary }]}>
              Das hat {ready.grant.name ?? 'diese App'} in deinem Namen geschrieben. Löschst du etwas, bleibt die App verbunden.
            </Text>
            {notice ? (
              <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface }]} accessibilityLiveRegion="polite">
                <Text style={[styles.text, { color: colors.textPrimary }]}>{notice}</Text>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          older === null ? <Text style={[styles.text, { color: colors.textTertiary }]}>Hier steht gerade nichts.</Text> : undefined
        }
        ListFooterComponent={
          <View style={styles.footer}>
            {older === null ? null : loadingMore ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              textButton('Ältere laden', () => void loadMore(), colors.primary)
            )}
            {removing ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              textButton('App entfernen und alles löschen', onRemoveAll, colors.error)
            )}
          </View>
        }
      />
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Zurück">
          <ChevronLeftIcon width={24} height={24} color={colors.textPrimary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]} numberOfLines={1}>
          {ready ? (ready.grant.name ?? 'Unbenannte App') : 'Verbundene App'}
        </Text>
        <View style={styles.headerSpacer} />
      </View>
      {content}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, gap: 12 },
  headerTitle: { flexShrink: 1, fontFamily: fontFamily.semiBold, fontSize: 17 },
  headerSpacer: { width: 24 },
  loader: { marginTop: 32 },
  list: { paddingHorizontal: 16, paddingBottom: 40, gap: 12 },
  intro: { gap: 12 },
  card: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 6 },
  text: { fontFamily: fontFamily.regular, fontSize: 15, lineHeight: 22 },
  sub: { fontFamily: fontFamily.regular, fontSize: 13, lineHeight: 18 },
  action: { minHeight: 44, alignItems: 'flex-start', justifyContent: 'center' },
  footer: { marginTop: 12, gap: 8, alignItems: 'center' },
  textButton: { minHeight: 44, justifyContent: 'center' },
  textButtonLabel: { fontFamily: fontFamily.semiBold, fontSize: 15 },
});
