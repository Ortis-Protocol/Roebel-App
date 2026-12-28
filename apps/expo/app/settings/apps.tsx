/**
 * Settings → Verbundene Apps (delegated app keys, OSP-16).
 *
 * Another app never gets the member's own key. It gets a key of its own that
 * may write only what the member allowed, only until a date, and that the
 * member can end here. Three things happen on this screen:
 *   1. connect: paste or scan the app's link, then read what it asks for,
 *   2. decide: "Erlauben" is the only way a permission is ever signed,
 *   3. manage: stop an app (posts stay) or remove it (its posts are deleted).
 *
 * The app key itself is never shown: it is a technical id, not something a
 * person can judge. Name, website, the list of rights and the end date are.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { RelayClient } from '@ortis-protocol/nostr';

import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import ChevronLeftIcon from '@/assets/icons/chevron-left.svg';
import { type NostrIdentity, getRegisteredAt, loadStoredIdentity } from '@/lib/nostr/identity';
import { roebelRelayPort } from '@/lib/nostr/publish';
import { fetchAppKeysEnabled } from '@/lib/supabase-app-settings';
import { hostOf, parseConnectUri } from '@/lib/nostr/app-keys/connect';
import { type GrantRow, formatDay, kindLabels, loadGrants, removeGrant, stopGrant } from '@/lib/nostr/app-keys/grants';
import { type GrantProposal, type SessionResult, runGrantSession } from '@/lib/nostr/app-keys/session';

const BARCODE_SETTINGS: { barcodeTypes: 'qr'[] } = { barcodeTypes: ['qr'] };
const unixNow = () => Math.floor(Date.now() / 1000);

type Mode =
  | { name: 'list' }
  | { name: 'connect' }
  | { name: 'waiting' }
  | { name: 'decide'; proposal: GrantProposal }
  | { name: 'saving' };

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
  const [mode, setMode] = useState<Mode>({ name: 'list' });
  const [link, setLink] = useState('');
  const [scanning, setScanning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [permission, requestPermission] = useCameraPermissions();

  /** The running connection, so leaving the screen or tapping "Abbrechen" stops it. */
  const signal = useRef<{ cancelled: boolean } | null>(null);
  const decision = useRef<((yes: boolean) => void) | null>(null);
  /** The camera reports the same code many times a second; only the first starts a connection. */
  const connecting = useRef(false);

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

  const cancel = useCallback(() => {
    if (signal.current) signal.current.cancelled = true;
    decision.current?.(false);
    decision.current = null;
    setScanning(false);
    setMode({ name: 'list' });
  }, []);

  const connect = useCallback(
    async (raw: string) => {
      if (!identity) return;
      const request = parseConnectUri(raw);
      if (!request) {
        setNotice('Das ist kein Verbindungslink einer App. Er beginnt mit „nostrconnect://“.');
        return;
      }
      if (connecting.current) return;
      connecting.current = true;
      setNotice(null);
      setScanning(false);
      setMode({ name: 'waiting' });
      const mine = { cancelled: false };
      signal.current = mine;
      const client = new RelayClient(request.relays[0], { timeoutMs: 8000 });
      let result: SessionResult;
      try {
        result = await runGrantSession({
          request,
          identity,
          relay: { publish: (e) => client.publish(e), query: (f) => client.query(f as never) },
          signal: mine,
          approve: (proposal) =>
            new Promise<boolean>((resolve) => {
              decision.current = resolve;
              // The name and website shown are the ones in the signed request; the link's are a fallback.
              setMode({
                name: 'decide',
                proposal: { ...proposal, name: proposal.name ?? request.name, url: proposal.url ?? request.url },
              });
            }),
        });
      } catch {
        result = { status: 'relay-error', message: 'failed' };
      } finally {
        client.close();
        connecting.current = false;
      }
      decision.current = null;
      if (mine.cancelled) return;

      if (result.status !== 'granted') {
        setNotice(resultMessage(result));
        setMode({ name: 'list' });
        return;
      }
      // The app has its signed permission; the node only honours it once it is on the node's relay.
      setMode({ name: 'saving' });
      let saved = { ok: false, message: '' };
      try {
        saved = await roebelRelayPort().publish(result.grant);
      } catch {
        saved = { ok: false, message: '' };
      }
      setNotice(
        saved.ok
          ? 'Erlaubt. Es kann ein paar Minuten dauern, bis die App schreiben kann.'
          : 'Die Erlaubnis konnte nicht gespeichert werden. Die App kann deshalb noch nicht schreiben. Bitte später erneut verbinden.',
      );
      setLink('');
      setMode({ name: 'list' });
      await reload(identity);
    },
    [identity, reload],
  );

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

  const onRemove = useCallback(
    (grant: GrantRow) => {
      if (!identity) return;
      Alert.alert(
        'App entfernen und Beiträge löschen?',
        `Alles, was ${grant.name ?? 'diese App'} in deinem Namen geschrieben hat, wird auf dem Röbeler Server gelöscht. Andere, die es schon geladen haben, können es behalten. Das lässt sich nicht rückgängig machen.`,
        [
          { text: 'Abbrechen', style: 'cancel' },
          {
            text: 'Entfernen und löschen',
            style: 'destructive',
            onPress: async () => {
              setBusyKey(grant.appKey);
              const done = await removeGrant(identity.secretKey, grant.appKey, roebelRelayPort(), unixNow()).catch(() => ({ ok: false, message: '' }));
              setBusyKey(null);
              setNotice(done.ok ? 'Entfernt. Das Löschen kann ein paar Minuten dauern.' : 'Das hat nicht geklappt. Bitte später erneut versuchen.');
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

  const primaryButton = (label: string, onPress: () => void, disabled = false) => (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.primary, { backgroundColor: colors.primary, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 }]}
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
  } else if (mode.name === 'decide') {
    const { proposal } = mode;
    const host = hostOf(proposal.url);
    body = (
      <View style={styles.block}>
        <Text style={[styles.lead, { color: colors.textPrimary }]}>{proposal.name ?? 'Eine App'} möchte in deinem Namen schreiben</Text>
        {host ? <Text style={[styles.text, { color: colors.textSecondary }]}>{host}</Text> : null}
        <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          <Text style={[styles.cardLabel, { color: colors.textSecondary }]}>Die App darf</Text>
          {kindLabels(proposal.kinds).map((label) => (
            <Text key={label} style={[styles.cardLine, { color: colors.textPrimary }]}>• {label}</Text>
          ))}
          <Text style={[styles.cardLabel, styles.cardLabelGap, { color: colors.textSecondary }]}>Gültig bis</Text>
          <Text style={[styles.cardLine, { color: colors.textPrimary }]}>{formatDay(proposal.until)}</Text>
        </View>
        <Text style={[styles.text, { color: colors.textSecondary }]}>
          Die App bekommt nicht deinen Schlüssel. Sie kann dein Profil nicht ändern, nichts von dir löschen und nicht abstimmen. Du kannst sie hier jederzeit beenden.
        </Text>
        {primaryButton('Erlauben', () => decision.current?.(true))}
        {textButton('Ablehnen', () => decision.current?.(false))}
      </View>
    );
  } else if (mode.name === 'waiting' || mode.name === 'saving') {
    body = (
      <View style={styles.block}>
        <ActivityIndicator color={colors.primary} />
        <Text style={[styles.text, styles.center, { color: colors.textSecondary }]}>
          {mode.name === 'waiting' ? 'Warte auf die Anfrage der App …' : 'Erlaubnis wird gespeichert …'}
        </Text>
        {mode.name === 'waiting' ? textButton('Abbrechen', cancel) : null}
      </View>
    );
  } else if (mode.name === 'connect') {
    body = (
      <View style={styles.block}>
        <Text style={[styles.lead, { color: colors.textPrimary }]}>App verbinden</Text>
        <Text style={[styles.text, { color: colors.textSecondary }]}>
          Die andere App zeigt dir einen Link oder einen QR-Code. Füge den Link hier ein oder scanne den Code. Danach siehst du, was die App darf, und entscheidest.
        </Text>
        {scanning ? (
          permission?.granted ? (
            <View style={styles.camera}>
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                barcodeScannerSettings={BARCODE_SETTINGS}
                onBarcodeScanned={({ data }) => {
                  if (parseConnectUri(data)) void connect(data);
                  else setNotice('Das ist kein Verbindungscode einer App.');
                }}
              />
            </View>
          ) : (
            textButton('Kamera erlauben', () => void requestPermission().catch(() => undefined), colors.primary)
          )
        ) : (
          <TextInput
            value={link}
            onChangeText={setLink}
            placeholder="nostrconnect://…"
            placeholderTextColor={colors.textTertiary}
            autoCapitalize="none"
            autoCorrect={false}
            multiline
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
            accessibilityLabel="Verbindungslink der App"
          />
        )}
        {scanning ? null : primaryButton('Verbinden', () => void connect(link), link.trim().length === 0)}
        {scanning
          ? textButton('Link einfügen statt scannen', () => setScanning(false))
          : textButton('Aus der Zwischenablage einfügen', () => void Clipboard.getStringAsync().then((value) => setLink(value.trim())).catch(() => undefined))}
        {scanning ? null : textButton('QR-Code scannen', () => { setNotice(null); setScanning(true); })}
        {textButton('Abbrechen', cancel)}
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
                  {textButton('Entfernen und Beiträge löschen', () => onRemove(grant), colors.error)}
                </View>
              )}
            </View>
          ))
        )}
        {primaryButton('App verbinden', () => { setNotice(null); setMode({ name: 'connect' }); })}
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
  center: { textAlign: 'center' },
  notice: { borderWidth: 1, borderRadius: 12, padding: 14 },
  card: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 4 },
  cardTitle: { fontFamily: fontFamily.semiBold, fontSize: 16 },
  cardSub: { fontFamily: fontFamily.regular, fontSize: 13, lineHeight: 18 },
  cardLabel: { fontFamily: fontFamily.medium, fontSize: 13 },
  cardLabelGap: { marginTop: 10 },
  cardLine: { fontFamily: fontFamily.regular, fontSize: 15, lineHeight: 22 },
  rowActions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, marginTop: 8 },
  rowBusy: { marginTop: 12, alignSelf: 'flex-start' },
  input: { borderWidth: 1, borderRadius: 12, padding: 14, minHeight: 88, fontFamily: fontFamily.regular, fontSize: 14, textAlignVertical: 'top' },
  camera: { height: 300, borderRadius: 16, overflow: 'hidden', backgroundColor: '#000' },
  primary: { minHeight: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  primaryText: { fontFamily: fontFamily.semiBold, fontSize: 16 },
  textButton: { minHeight: 44, justifyContent: 'center', alignSelf: 'center' },
  textButtonLabel: { fontFamily: fontFamily.semiBold, fontSize: 15 },
});
