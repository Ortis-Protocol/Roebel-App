import { useContentDimensions } from '@/lib/layout/useLayoutClass';
import React, { useCallback, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSnackbar } from '@/context/SnackbarContext';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import { useChatActions, useChatBootstrap } from '@/context/ChatContext';
import { ChatApiError, type ChatConnector, type ChatConnectorList } from '@/lib/chat/api';
import { buildMcpHeaders, isLikelyMcpUrl } from '@/lib/chat/connections';
import {
  CONNECTOR_GROUPS, CONNECTOR_SERVICES, customService, searchServices, serviceForConnector, type ConnectorService,
} from '@/lib/chat/connector-catalog';
import { findDirectThread } from '@/lib/chat/inspiration';
import Animated, { FadeIn } from 'react-native-reanimated';
import { BlackPillButton, GlassCircleButton, ShimmerBlock, chatFont, chatSize, haloShadow, useChatTokens } from '@/components/chat';
import { ConnectSheet } from '@/components/chat/connect/ConnectSheet';
import { ProgressRing } from '@/components/chat/connect/ProgressRing';
import { ServiceTile, type TileState } from '@/components/chat/connect/ServiceTile';
import { errorText, shareMicrosoftAdminLink, useConnectFlow } from '@/components/chat/connect/useConnectFlow';

const GAP = 9;

/** "Verbindungen": the directory of services the assistants can work with, plus own MCP servers. */
export default function ChatConnectionsScreen() {
  const t = useChatTokens();
  const { colors, variant } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { width } = useContentDimensions();
  const { showSnackbar } = useSnackbar();
  const boot = useChatBootstrap();
  const { fetchConnectors, addMcpConnector, deleteConnector, refreshConnector, createThread } = useChatActions();

  const [list, setList] = useState<ChatConnectorList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [auth, setAuth] = useState('');
  const [adding, setAdding] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<ChatConnectorList | null> => {
    try {
      const res = await fetchConnectors();
      setList(res);
      setError(null);
      return res;
    } catch (err) {
      setError(errorText(err, 'Deine Verbindungen konnten nicht geladen werden.'));
      return null;
    }
  }, [fetchConnectors]);

  const { target, setTarget, open, close, connect } = useConnectFlow(load);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const connected = useMemo(() => list?.connectors ?? [], [list]);
  const connectedIds = useMemo(() => new Set(connected.map((c) => serviceForConnector(c).id)), [connected]);
  // Only services this server can really connect are listed; nothing shows before the list has loaded.
  const available = (s: ConnectorService) => !!list
    && (s.kind === 'google' ? list.googleAvailable : s.kind === 'microsoft' ? list.microsoftAvailable : list.services.includes(s.id));
  const results = query.trim() ? searchServices(query).filter((s) => connectedIds.has(s.id) || available(s)) : null;
  // Light pages are grey with white cards; in the dark themes the cards are the lighter surface already.
  const page = variant === 'light' ? t.groupedBackground : t.background;
  const tileWidth = Math.floor((Math.min(width, 720) - chatSize.screenPadH * 2 - GAP * 2) / 3);

  const stateOf = (s: ConnectorService): TileState => {
    const c = connected.find((x) => serviceForConnector(x).id === s.id);
    if (c) return c.status === 'active' ? 'connected' : 'broken';
    return available(s) ? 'open' : 'soon';
  };

  const skeletonTile = (i: number) => (
    <View key={i} style={[styles.skeletonTile, { width: tileWidth, backgroundColor: t.surface }]}>
      <ShimmerBlock width={48} height={48} radius={24} />
      <ShimmerBlock width={tileWidth * 0.5} height={12} radius={6} style={styles.skeletonName} />
    </View>
  );

  const serviceTile = (s: ConnectorService) => (
    <ServiceTile
      key={s.id}
      service={s}
      state={stateOf(s)}
      width={tileWidth}
      onPress={() => open(s, connected.find((c) => serviceForConnector(c).id === s.id) ?? null)}
    />
  );

  const connectedTile = (c: ChatConnector) => {
    const s = serviceForConnector(c);
    return <ServiceTile key={c.id} service={s} state={c.status === 'active' ? 'connected' : 'broken'} width={tileWidth} onPress={() => open(s, c)} />;
  };

  // ── Actions of the open sheet ──
  const assistant = boot.presets.find((b) => b.tools?.includes('connectors')) ?? null;
  const tryIt = async (service: ConnectorService) => {
    if (!assistant) return;
    try {
      const existing = findDirectThread(boot.threads, assistant.id);
      const threadId = existing ? existing.id : (await createThread([assistant.id])).thread.id;
      close();
      // Let the sheet's window go first; iOS drops a push made underneath it.
      setTimeout(() => router.push({ pathname: '/chat/[threadId]', params: { threadId, prefill: service.tryPrompt } } as unknown as Href), Platform.OS === 'ios' ? 80 : 0);
    } catch (err) {
      showSnackbar({ message: errorText(err, 'Der Chat konnte nicht geöffnet werden.') });
    }
  };

  const disconnect = async (c: ChatConnector) => {
    setBusy(true);
    try {
      await deleteConnector(c.id);
      setList((l) => (l ? { ...l, connectors: l.connectors.filter((x) => x.id !== c.id) } : l));
      close();
      showSnackbar({ message: `${serviceForConnector(c).name} ist getrennt.` });
    } catch (err) {
      close();
      showSnackbar({ message: errorText(err, 'Trennen fehlgeschlagen.') });
    } finally {
      setBusy(false);
    }
  };

  const refresh = async (c: ChatConnector) => {
    setBusy(true);
    try {
      const fresh = await refreshConnector(c.id);
      setTarget((cur) => (cur?.connector?.id === c.id
        ? { ...cur, connector: fresh, phase: fresh.status === 'active' ? 'done' : 'error', message: fresh.lastError }
        : cur));
      void load();
    } catch (err) {
      close();
      showSnackbar({ message: errorText(err, 'Aktualisieren fehlgeschlagen.') });
    } finally {
      setBusy(false);
    }
  };

  const sheetExtra = (() => {
    if (!target) return null;
    if (target.service.id === 'microsoft' && (target.needsAdmin || target.phase === 'intro')) {
      return { label: target.needsAdmin ? 'Freigabe-Link an die IT schicken' : 'Arbeitskonto? Freigabe-Link an die IT schicken', onPress: shareMicrosoftAdminLink };
    }
    // Reading mail is a separate, opt-in Google consent (restricted scope).
    if (target.service.id === 'google' && target.phase === 'done' && target.connector?.readsMail === false) {
      return { label: 'E-Mails lesen erlauben', onPress: () => void connect(target.service, { mailRead: true }) };
    }
    // Selling appointments inside listings uses Calendly's own key, see settings/verknuepfungen/calendly.
    if (target.service.id === 'calendly' && (target.phase === 'intro' || target.phase === 'done')) {
      return {
        label: 'Termine in deinen Anzeigen buchen lassen',
        onPress: () => {
          close();
          setTimeout(() => router.push('/settings/verknuepfungen/calendly' as Href), Platform.OS === 'ios' ? 80 : 0);
        },
      };
    }
    return null;
  })();

  // ── Own MCP server ──
  const add = async () => {
    const n = name.trim();
    const u = url.trim();
    if (!n) return setFormError('Bitte gib einen Namen ein.');
    if (!isLikelyMcpUrl(u)) return setFormError('Bitte gib eine vollständige https-Adresse ein.');
    setFormError(null);
    setAdding(true);
    const done = () => {
      setName('');
      setUrl('');
      setAuth('');
      setFormOpen(false);
    };
    try {
      const created = await addMcpConnector({ name: n, url: u, headers: buildMcpHeaders(auth) });
      done();
      await load();
      open(serviceForConnector(created), created);
    } catch (err) {
      // The server wants a sign-in instead of a key: same flow as the listed services.
      if (err instanceof ChatApiError && err.code === 'auth_required' && !auth.trim()) {
        done();
        void connect(customService(n, u));
      } else setFormError(errorText(err, 'Der MCP-Server konnte nicht verbunden werden.'));
    } finally {
      setAdding(false);
    }
  };

  const inputStyle = [styles.input, { color: t.textPrimary, backgroundColor: page }];

  return (
    <KeyboardAvoidingView style={[styles.root, { backgroundColor: page }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.bar, { paddingTop: insets.top + 8 }]}>
        <GlassCircleButton accessibilityLabel="Zurück" onPress={() => (router.canGoBack() ? router.back() : router.replace('/chat' as Href))}>
          <Feather name="chevron-left" size={26} color={t.icon} />
        </GlassCircleButton>
        {list ? (
          <View style={[styles.count, haloShadow(t), { backgroundColor: t.surface }]} accessible accessibilityLabel={`${connected.length} von ${list.limit} Verbindungen genutzt`}>
            <ProgressRing size={15} stroke={2.5} color={colors.primary} track={t.separator} value={connected.length / list.limit} />
            <Text style={[styles.countText, { color: t.textPrimary }]}>{`${connected.length} von ${list.limit}`}</Text>
          </View>
        ) : null}
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.textTertiary} />}
      >
        <Text accessibilityRole="header" style={[styles.title, { color: t.textPrimary }]}>Dienste verbinden</Text>
        <Text style={[styles.lead, { color: t.textSecondary }]}>Dein Assistent arbeitet dann mit deinen Terminen, Notizen und Zahlungen.</Text>

        <View style={[styles.search, { backgroundColor: t.surface, borderColor: t.separator }]}>
          <Feather name="search" size={19} color={t.textSecondary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Dienst oder Aufgabe suchen"
            placeholderTextColor={t.textSecondary}
            autoCorrect={false}
            returnKeyType="search"
            style={[styles.searchInput, { color: t.textPrimary }]}
            accessibilityLabel="Dienst oder Aufgabe suchen"
          />
          {query ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Suche leeren" hitSlop={12} onPress={() => setQuery('')}>
              <Feather name="x" size={18} color={t.textSecondary} />
            </Pressable>
          ) : null}
        </View>

        {error ? (
          <Pressable accessibilityRole="button" onPress={() => void load()} style={[styles.notice, { backgroundColor: t.recordingBg }]}>
            <Text style={[styles.noticeText, { color: t.textPrimary }]}>{error}</Text>
            <Text style={[styles.noticeAction, { color: t.textPrimary }]}>Erneut versuchen</Text>
          </Pressable>
        ) : null}

        {!list ? (
          error ? null : (
            <View accessible accessibilityLabel="Dienste werden geladen">
              {[6, 3].map((n, g) => (
                <View key={g}>
                  <View style={styles.sectionRow}>
                    <ShimmerBlock width={g ? 90 : 130} height={14} radius={7} />
                  </View>
                  <View style={styles.grid}>{Array.from({ length: n }, (_, i) => skeletonTile(i))}</View>
                </View>
              ))}
            </View>
          )
        ) : results ? (
          results.length ? (
            <View style={[styles.grid, styles.results]}>{results.map(serviceTile)}</View>
          ) : (
            <Text style={[styles.empty, { color: t.textSecondary }]}>
              Diesen Dienst gibt es hier noch nicht. Hat er eine MCP-Adresse, kannst du ihn unten selbst hinzufügen.
            </Text>
          )
        ) : (
          <Animated.View entering={FadeIn.duration(200)}>
            {connected.length ? (
              <>
                <Text accessibilityRole="header" style={[styles.section, styles.sectionAlone, { color: t.textPrimary }]}>Verbunden</Text>
                <View style={styles.grid}>{connected.map(connectedTile)}</View>
              </>
            ) : null}
            {CONNECTOR_GROUPS.map((g) => {
              const items = CONNECTOR_SERVICES.filter((s) => s.group === g.id && !connectedIds.has(s.id) && available(s));
              if (!items.length) return null;
              return (
                <View key={g.id}>
                  <View style={styles.sectionRow}>
                    <Text accessibilityRole="header" style={[styles.section, { color: t.textPrimary }]}>{g.title}</Text>
                    {g.id === 'popular' ? (
                      <View style={styles.hint}>
                        <View style={[styles.hintDot, { backgroundColor: t.check }]} />
                        <Text style={[styles.hintText, { color: t.textSecondary }]}>Nur anmelden</Text>
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.grid}>{items.map(serviceTile)}</View>
                </View>
              );
            })}
          </Animated.View>
        )}

        <Text accessibilityRole="header" style={[styles.section, styles.sectionAlone, { color: t.textPrimary }]}>Anderer Dienst</Text>
        <View style={[styles.form, { backgroundColor: t.surface }]}>
          {formOpen ? (
            <>
              <TextInput value={name} onChangeText={setName} placeholder="Name" placeholderTextColor={t.textSecondary} maxLength={60} style={inputStyle} accessibilityLabel="Name des Dienstes" />
              <TextInput
                value={url}
                onChangeText={setUrl}
                placeholder="MCP-Adresse, https://…"
                placeholderTextColor={t.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                maxLength={2000}
                style={inputStyle}
                accessibilityLabel="MCP-Adresse des Dienstes"
              />
              <TextInput
                value={auth}
                onChangeText={setAuth}
                placeholder="Zugangsschlüssel (falls nötig)"
                placeholderTextColor={t.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
                maxLength={4000}
                style={inputStyle}
                accessibilityLabel="Zugangsschlüssel, falls nötig"
              />
              {formError ? <Text style={[styles.formError, { color: t.recordingRed }]}>{formError}</Text> : null}
              <View style={styles.formButtons}>
                <Pressable accessibilityRole="button" onPress={() => { setFormOpen(false); setFormError(null); }} style={styles.cancel}>
                  <Text style={[styles.cancelText, { color: t.textSecondary }]}>Abbrechen</Text>
                </Pressable>
                <BlackPillButton label="Verbinden" onPress={add} loading={adding} style={styles.addButton} />
              </View>
            </>
          ) : (
            <Pressable accessibilityRole="button" onPress={() => setFormOpen(true)} style={({ pressed }) => [styles.addRow, { opacity: pressed ? 0.6 : 1 }]}>
              <View style={styles.addText}>
                <Text style={[styles.addTitle, { color: t.textPrimary }]}>Eigenen MCP-Server hinzufügen</Text>
                <Text style={[styles.addSub, { color: t.textSecondary }]}>Für Dienste mit eigener MCP-Adresse</Text>
              </View>
              <Feather name="plus" size={20} color={t.textSecondary} />
            </Pressable>
          )}
        </View>
      </ScrollView>

      {target ? (
        <ConnectSheet
          service={target.service}
          phase={target.phase}
          connector={target.connector}
          message={target.message}
          busy={busy}
          onClose={close}
          onConnect={() => void connect(target.service)}
          onDisconnect={() => (target.connector ? void disconnect(target.connector) : undefined)}
          onRefresh={target.connector?.kind === 'mcp' ? () => void refresh(target.connector!) : undefined}
          onTry={assistant ? () => void tryIt(target.service) : undefined}
          extra={sheetExtra}
        />
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: chatSize.screenPadH, paddingBottom: 10 },
  count: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 34, borderRadius: 17, paddingHorizontal: 13 },
  countText: { fontFamily: chatFont.medium, fontSize: 14, fontVariant: ['tabular-nums'] },
  content: { paddingHorizontal: chatSize.screenPadH, maxWidth: 720, width: '100%', alignSelf: 'center' },
  title: { fontFamily: fontFamily.heading, fontSize: 32, lineHeight: 38, letterSpacing: -0.5, marginTop: 12 },
  lead: { fontFamily: chatFont.regular, fontSize: 16, lineHeight: 22, marginTop: 5 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 11, height: 52, borderRadius: 18, borderWidth: 1, paddingHorizontal: 16, marginTop: 20 },
  searchInput: { flex: 1, height: 50, fontFamily: chatFont.regular, fontSize: 16, paddingVertical: 0 },
  notice: { borderRadius: 18, padding: 14, marginTop: 14, gap: 4 },
  noticeText: { fontFamily: chatFont.regular, fontSize: 15, lineHeight: 20 },
  noticeAction: { fontFamily: chatFont.semiBold, fontSize: 15 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 26, marginBottom: 10 },
  section: { fontFamily: chatFont.medium, fontSize: 16, lineHeight: 21 },
  sectionAlone: { marginTop: 26, marginBottom: 10 },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  hintDot: { width: 6, height: 6, borderRadius: 3 },
  hintText: { fontFamily: chatFont.regular, fontSize: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  results: { marginTop: 18 },
  skeletonTile: { height: 108, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  skeletonName: { marginTop: 12 },
  empty: { fontFamily: chatFont.regular, fontSize: 15, lineHeight: 21, marginTop: 20 },
  form: { borderRadius: 24, padding: 14, gap: 10 },
  input: { fontFamily: chatFont.regular, fontSize: 16, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
  formError: { fontFamily: chatFont.regular, fontSize: 14, lineHeight: 19, marginHorizontal: 2 },
  formButtons: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 12, marginTop: 2 },
  cancel: { paddingHorizontal: 8, paddingVertical: 10 },
  cancelText: { fontFamily: chatFont.medium, fontSize: 15 },
  addButton: { minWidth: 140, alignSelf: 'auto' },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4, minHeight: 44 },
  addText: { flex: 1 },
  addTitle: { fontFamily: chatFont.medium, fontSize: 16 },
  addSub: { fontFamily: chatFont.regular, fontSize: 14, marginTop: 2 },
});
