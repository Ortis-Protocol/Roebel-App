/**
 * Settings → Verbundene Apps (delegated app keys, OSP-16).
 *
 * Another app never gets the member's own key. It gets a key of its own that
 * may write only what the member allowed, only until a date, and that the
 * member can end here. Three things happen on this screen:
 *   1. connect: paste or scan the app's link, then read what it asks for (AppConnectSheet),
 *   2. decide: "Erlauben" is the only way a permission is ever signed,
 *   3. manage: stop an app (posts stay), or open what it wrote to delete single
 *      entries or the app with all of them (app-entries.tsx).
 *
 * The app key itself is never shown: it is a technical id, not something a
 * person can judge. Name, website, the list of rights and the end date are.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { RelayClient } from '@ortis-protocol/nostr';

import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import { AppConnectSheet, type AppConnectState } from '@/components/chat/connect/AppConnectSheet';
import ChevronLeftIcon from '@/assets/icons/chevron-left.svg';
import { type NostrIdentity, getRegisteredAt, loadStoredIdentity } from '@/lib/nostr/identity';
import { roebelRelayPort } from '@/lib/nostr/publish';
import { fetchAppKeysEnabled } from '@/lib/supabase-app-settings';
import { hostOf, parseConnectUri } from '@/lib/nostr/app-keys/connect';
import { type GrantRow, formatDay, kindLabels, loadGrants, stopGrant } from '@/lib/nostr/app-keys/grants';
import { type SessionResult, runGrantSession } from '@/lib/nostr/app-keys/session';

/** Each step stays readable even when the app answers at once. */
const MIN_STEP_MS = 1300;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, ms)));
const unixNow = () => Math.floor(Date.now() / 1000);

/** What to tell the member when a connection did not end in a permission. */
function resultMessage(result: SessionResult): string | null {
  switch (result.status) {
    case 'granted':
    case 'cancelled':
      return null;
    case 'declined':
      return 'Abgelehnt. Die App hat keine Erlaubnis bekommen.';
    case 'timeout':
      return 'Die App hat nicht geantwortet. Öffne den Link in der App neu und versuche es noch einmal.';
    case 'relay-error':
      return 'Die Verbindung zur App ist nicht zustande gekommen. Bitte später erneut versuchen.';
    case 'invalid':
      if (result.reason === 'too-long') return 'Die App wollte eine Erlaubnis für länger als ein Jahr. Das ist nicht möglich.';
      if (result.reason === 'kind-not-grantable') return 'Die App wollte etwas, das keine App für dich tun darf, zum Beispiel dein Profil ändern.';
      return 'Die Anfrage der App war nicht gültig. Es wurde nichts erlaubt.';
  }
}

export default function ConnectedAppsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  /** Set when the screen was opened by an app's link instead of from the settings. */
  const { connect: linked } = useLocalSearchParams<{ connect?: string }>();
  const handledLink = useRef<string | null>(null);

  const [identity, setIdentity] = useState<NostrIdentity | null | undefined>(undefined);
  const [grants, setGrants] = useState<GrantRow[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [sheet, setSheet] = useState<AppConnectState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  /** The running connection. `cancelled` stops it; `hidden` only closes the sheet while an allowed app is being saved. */
  const signal = useRef<{ cancelled: boolean; hidden: boolean } | null>(null);
  const decision = useRef<((yes: boolean) => void) | null>(null);

  const reload = useCallback(async (current: NostrIdentity) => {
    setLoadError(false);
    try {
      setGrants(await loadGrants(current.publicKey, roebelRelayPort(), unixNow()));
    } catch {
      setGrants(null);
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const stored = (await getRegisteredAt()) ? await loadStoredIdentity() : null;
      if (cancelled) return;
      setIdentity(stored);
      if (stored) await reload(stored);
    })();
    return () => {
      cancelled = true;
      if (signal.current) signal.current.cancelled = true;
      decision.current?.(false);
    };
  }, [reload]);

  // Coming back from an app's entries: it may have been removed there.
  const left = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (left.current) {
        left.current = false;
        void loadStoredIdentity().then((stored) => (stored ? reload(stored) : undefined));
      }
      return () => {
        left.current = true;
      };
    }, [reload]),
  );

  const closeSheet = useCallback(() => {
    const running = signal.current;
    // Already allowed: the permission still has to reach the node, only the sheet goes.
    if (running && sheet?.phase === 'saving') running.hidden = true;
    else if (running) running.cancelled = true;
    decision.current?.(false);
    decision.current = null;
    setSheet(null);
  }, [sheet?.phase]);

  const connect = useCallback(
    async (raw: string) => {
      if (!identity) return;
      const request = parseConnectUri(raw);
      if (!request) {
        setSheet({ phase: 'intro', message: 'Das ist kein Verbindungslink einer App. Er beginnt mit „nostrconnect://“.' });
        return;
      }
      // The camera reports the same code many times a second; only the first starts a connection.
      if (signal.current && !signal.current.cancelled && !signal.current.hidden) return;
      const mine = { cancelled: false, hidden: false };
      signal.current = mine;
      const startedAt = Date.now();
      let app = { name: request.name, url: request.url };
      setNotice(null);
      setSheet({ phase: 'waiting', ...app });
      const client = new RelayClient(request.relays[0], { timeoutMs: 8000 });
      let result: SessionResult;
      try {
        result = await runGrantSession({
          request,
          identity,
          relay: { publish: (e) => client.publish(e), query: (f) => client.query(f as never) },
          signal: mine,
          approve: async (proposal) => {
            await pause(startedAt + MIN_STEP_MS - Date.now());
            if (mine.cancelled) return false;
            // The name and website shown are the ones in the signed request; the link's are a fallback.
            app = { name: proposal.name ?? request.name, url: proposal.url ?? request.url };
            return new Promise<boolean>((resolve) => {
              decision.current = resolve;
              setSheet({ phase: 'decide', ...app, kinds: proposal.kinds, until: proposal.until });
            });
          },
        });
      } catch {
        result = { status: 'relay-error', message: 'failed' };
      } finally {
        client.close();
      }
      const finish = () => {
        if (signal.current === mine) signal.current = null;
      };

      if (result.status !== 'granted') {
        finish();
        if (mine.cancelled) return;
        const message = resultMessage(result);
        if (result.status === 'declined' || mine.hidden) {
          setSheet(null);
          setNotice(message);
        } else {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
          setSheet({ phase: 'error', ...app, message });
        }
        return;
      }
      // The app has its signed permission; the node only honours it once it is on the node's relay.
      let saved = { ok: false, message: '' };
      try {
        [saved] = await Promise.all([roebelRelayPort().publish(result.grant), pause(MIN_STEP_MS)]);
      } catch {
        saved = { ok: false, message: '' };
      }
      finish();
      const failed = 'Die Erlaubnis konnte nicht gespeichert werden. Die App kann deshalb noch nicht schreiben. Bitte später erneut verbinden.';
      if (mine.hidden || mine.cancelled) {
        setNotice(saved.ok ? 'Erlaubt. Es kann ein paar Minuten dauern, bis die App schreiben kann.' : failed);
      } else {
        Haptics.notificationAsync(saved.ok ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error).catch(() => {});
        setSheet((cur) => (saved.ok ? { ...cur, ...app, phase: 'done' } : { phase: 'error', ...app, message: failed }));
      }
      await reload(identity);
    },
    [identity, reload],
  );

  const decide = useCallback((yes: boolean) => {
    const resolve = decision.current;
    if (!resolve) return;
    decision.current = null;
    setSheet((cur) => (yes && cur ? { ...cur, phase: 'saving' } : null));
    resolve(yes);
  }, []);

  // Opened by a link: start the connection once. Nothing is signed by this,
  // the member still decides on the next view.
  useEffect(() => {
    if (!linked || !identity || handledLink.current === linked) return;
    handledLink.current = linked;
    let cancelled = false;
    void fetchAppKeysEnabled().then((on) => {
      if (cancelled) return;
      if (on) void connect(linked);
      else setNotice('Apps verbinden ist noch nicht freigeschaltet.');
    });
    return () => {
      cancelled = true;
    };
  }, [linked, identity, connect]);

  const onStop = useCallback(
    (grant: GrantRow) => {
      if (!identity) return;
      Alert.alert(
        'App beenden?',
        `${grant.name ?? 'Diese App'} kann danach nichts mehr in deinem Namen schreiben. Was sie bisher geschrieben hat, bleibt stehen.`,
        [
          { text: 'Abbrechen', style: 'cancel' },
          {
            text: 'Beenden',
            onPress: async () => {
              setBusyKey(grant.appKey);
              const done = await stopGrant(identity.secretKey, grant, roebelRelayPort(), unixNow()).catch(() => ({ ok: false, message: '' }));
              setBusyKey(null);
              setNotice(done.ok ? 'Beendet.' : 'Das hat nicht geklappt. Bitte später erneut versuchen.');
              await reload(identity);
            },
          },
        ],
      );
    },
    [identity, reload],
  );

  const header = (
    <View style={styles.header}>
      <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Zurück">
        <ChevronLeftIcon width={24} height={24} color={colors.textPrimary} />
      </Pressable>
      <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Verbundene Apps</Text>
      <View style={styles.headerSpacer} />
    </View>
  );

  const primaryButton = (label: string, onPress: () => void) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.primary, { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 }]}
    >
      <Text style={[styles.primaryText, { color: colors.primaryForeground }]}>{label}</Text>
    </Pressable>
  );

  const textButton = (label: string, onPress: () => void, color = colors.textSecondary) => (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" style={styles.textButton}>
      <Text style={[styles.textButtonLabel, { color }]}>{label}</Text>
    </Pressable>
  );

  let body: React.ReactNode;
  if (identity === undefined) {
    body = <ActivityIndicator style={styles.loader} color={colors.primary} />;
  } else if (identity === null) {
    body = (
      <View style={styles.block}>
        <Text style={[styles.lead, { color: colors.textPrimary }]}>Zuerst brauchst du deine Nostr-Identität.</Text>
        <Text style={[styles.text, { color: colors.textSecondary }]}>
          Sie ist dein Ausweis für öffentliche Beiträge. Erst damit kannst du einer anderen App erlauben, in deinem Namen zu schreiben.
        </Text>
        {primaryButton('Nostr-Identität einrichten', () => router.push('/settings/nostr' as any))}
      </View>
    );
  } else {
    body = (
      <View style={styles.block}>
        <Text style={[styles.text, { color: colors.textSecondary }]}>
          Hier erlaubst du anderen Apps, in deinem Namen zu schreiben. Jede App bekommt einen eigenen Schlüssel, der nur kann, was du erlaubst, und nur bis zu einem Datum.
        </Text>
        {loadError ? (
          <View style={styles.block}>
            <Text style={[styles.text, { color: colors.textSecondary }]}>Die Liste konnte nicht geladen werden.</Text>
            {textButton('Erneut versuchen', () => void reload(identity), colors.primary)}
          </View>
        ) : grants === null ? (
          <ActivityIndicator style={styles.loader} color={colors.primary} />
        ) : grants.length === 0 ? (
          <Text style={[styles.text, { color: colors.textTertiary }]}>Noch keine App verbunden.</Text>
        ) : (
          grants.map((grant) => (
            <View key={grant.appKey} style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface }]}>
              <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>{grant.name ?? 'Unbenannte App'}</Text>
              {hostOf(grant.url) ? <Text style={[styles.cardSub, { color: colors.textSecondary }]}>{hostOf(grant.url)}</Text> : null}
              {kindLabels(grant.kinds).map((label) => (
                <Text key={label} style={[styles.cardLine, { color: colors.textPrimary }]}>• {label}</Text>
              ))}
              <Text style={[styles.cardSub, styles.cardLabelGap, { color: colors.textSecondary }]}>
                {grant.running ? `Gültig bis ${formatDay(grant.end)}` : `Beendet am ${formatDay(grant.end)}. Bisherige Beiträge bleiben stehen.`}
              </Text>
              {busyKey === grant.appKey ? (
                <ActivityIndicator style={styles.rowBusy} color={colors.primary} />
              ) : (
                <View style={styles.rowActions}>
                  {grant.running ? textButton('Beenden', () => onStop(grant), colors.primary) : null}
                  {textButton('Geschriebenes ansehen', () => router.push({ pathname: '/settings/app-entries', params: { app: grant.appKey } } as any))}
                </View>
              )}
            </View>
          ))
        )}
        {primaryButton('App verbinden', () => { setNotice(null); setSheet({ phase: 'intro' }); })}
      </View>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      {header}
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {notice ? (
          <View style={[styles.notice, { borderColor: colors.border, backgroundColor: colors.surface }]} accessibilityLiveRegion="polite">
            <Text style={[styles.text, { color: colors.textPrimary }]}>{notice}</Text>
          </View>
        ) : null}
        {body}
      </ScrollView>
      {sheet ? (
        <AppConnectSheet
          state={sheet}
          onClose={closeSheet}
          onConnect={(link) => void connect(link)}
          onDecide={decide}
          onRetry={() => setSheet({ phase: 'intro' })}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  headerTitle: { fontFamily: fontFamily.semiBold, fontSize: 17 },
  headerSpacer: { width: 24 },
  scroll: { paddingHorizontal: 16, paddingBottom: 40, gap: 16 },
  block: { gap: 14 },
  loader: { marginTop: 32 },
  lead: { fontFamily: fontFamily.semiBold, fontSize: 20, lineHeight: 26 },
  text: { fontFamily: fontFamily.regular, fontSize: 15, lineHeight: 22 },
  notice: { borderWidth: 1, borderRadius: 12, padding: 14 },
  card: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 4 },
  cardTitle: { fontFamily: fontFamily.semiBold, fontSize: 16 },
  cardSub: { fontFamily: fontFamily.regular, fontSize: 13, lineHeight: 18 },
  cardLabelGap: { marginTop: 10 },
  cardLine: { fontFamily: fontFamily.regular, fontSize: 15, lineHeight: 22 },
  rowActions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, marginTop: 8 },
  rowBusy: { marginTop: 12, alignSelf: 'flex-start' },
  primary: { minHeight: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  primaryText: { fontFamily: fontFamily.semiBold, fontSize: 16 },
  textButton: { minHeight: 44, justifyContent: 'center', alignSelf: 'center' },
  textButtonLabel: { fontFamily: fontFamily.semiBold, fontSize: 15 },
});
