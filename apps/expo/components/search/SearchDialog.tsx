/**
 * Search everything, as a floating dialog over a blurred page (not a separate screen).
 *
 *   ┌ ✕   Alles  Events  Essen  Menschen  …            (●) ┐  ← kind tabs + search button
 *   │ ┌───────────────────────────────────────────────┐   │
 *   │ │ ( 🔍 Suchen …                              ✕ ) │   │  ← query field
 *   │ │ ( 📍 Mein Gebiet · Röbel/Müritz             )  │   │  ← where (Ortis place scope)
 *   │ │  Heute · Veranstaltungen                       │   │  ← what the query was read as
 *   │ │  recent searches / completions / results       │   │
 *   │ └───────────────────────────────────────────────┘   │
 *
 * The ranking (typos, synonyms, dates, diet, price, kinds) lives in lib/search; people and
 * organisations come from the server's account search. Questions go to the Suche assistant.
 */
import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Dimensions,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ImageSourcePropType,
} from 'react-native';
import type { TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { usePathname, useRouter, type Href } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import { useKeyboardHeight } from '@/hooks/useKeyboardHeight';
import { usePlaceScope } from '@/lib/place-scope';
import { logSearch } from '@/lib/firebase';
import { searchAccounts } from '@/lib/supabase-account-search';
import { goToTab } from '@/lib/navigation/goToTab';
import { useShellTabs } from '@/lib/navigation/useShellTabs';
import { askAssistant } from '@/lib/assistant/pending-ask';
import { parseIntent, ymd, type SearchKind } from '@/lib/search/intent';
import { highlightRanges } from '@/lib/search/normalize';
import {
  buildDoc,
  completions,
  didYouMean,
  rank,
  scoreDoc,
  type SearchDoc,
  type SearchHit,
} from '@/lib/search/engine';
import { pageIllustration } from '@/lib/search/pages';
import { useSearchIndex } from '@/lib/search/useSearchIndex';
import { forgetSearch, loadRecentSearches, rememberSearch } from '@/lib/search/recent';

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Called instead of onClose when a result is opened (Explore reopens search on back). */
  onNavigate?: () => void;
};

type Tab = { key: string; label: string; kinds: SearchKind[] | null };

const TABS: Tab[] = [
  { key: 'all', label: 'Alles', kinds: null },
  { key: 'events', label: 'Events', kinds: ['event', 'movie'] },
  { key: 'food', label: 'Essen', kinds: ['restaurant', 'dish'] },
  { key: 'people', label: 'Menschen', kinds: ['person', 'org'] },
  { key: 'market', label: 'Markt', kinds: ['listing', 'deal'] },
  { key: 'tours', label: 'Ausflüge', kinds: ['tour'] },
  { key: 'more', label: 'Mehr', kinds: ['page', 'miniapp', 'audio', 'proposal', 'news', 'post'] },
];

/** One-tap starting points; each shows off a different thing the search understands. */
const IDEAS = ['Heute', 'Am Wochenende', 'Mittagstisch', 'Kino', 'Kostenlos', 'Vegan', 'Radtouren', 'Flohmarkt'];

const KIND_ICON: Record<SearchKind, keyof typeof Feather.glyphMap> = {
  page: 'compass',
  event: 'calendar',
  movie: 'film',
  restaurant: 'coffee',
  dish: 'coffee',
  listing: 'tag',
  deal: 'percent',
  tour: 'map',
  miniapp: 'grid',
  audio: 'headphones',
  proposal: 'check-square',
  post: 'message-square',
  news: 'file-text',
  person: 'user',
  org: 'briefcase',
};

type PlaceMode = 'area' | 'home' | 'all';

const OPEN_MS = 300;
const CLOSE_MS = 200;

export default function SearchDialog({ visible, onClose, onNavigate }: Props) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();
  const keyboard = useKeyboardHeight();
  const scope = usePlaceScope();
  const shellTabs = useShellTabs();
  const canAsk = shellTabs.includes('search');

  // ── open / close animation ───────────────────────────────────────────────
  const [mounted, setMounted] = useState(visible);
  const progress = useSharedValue(0);
  /** Cancelled (not left for a result): forget the query once the fade-out is done. */
  const clearOnHide = useRef(false);
  const finishHide = useCallback(() => {
    setMounted(false);
    if (clearOnHide.current) {
      clearOnHide.current = false;
      setQuery('');
      setPanel('query');
      setTab(TABS[0]);
    }
  }, []);
  useEffect(() => {
    if (visible) {
      setMounted(true);
      progress.set(withTiming(1, { duration: OPEN_MS, easing: Easing.out(Easing.cubic) }));
    } else if (mounted) {
      progress.set(
        withTiming(0, { duration: CLOSE_MS, easing: Easing.in(Easing.quad) }, (done) => {
          if (done) runOnJS(finishHide)();
        })
      );
    }
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const backdropStyle = useAnimatedStyle(() => ({ opacity: progress.get() }));
  const headerStyle = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: [{ translateY: interpolate(progress.get(), [0, 1], [-10, 0]) }],
  }));
  const cardStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0, 0.6, 1], [0, 1, 1]),
    transform: [
      { translateY: interpolate(progress.get(), [0, 1], [-18, 0]) },
      { scale: interpolate(progress.get(), [0, 1], [0.96, 1]) },
    ],
  }));

  // ── state ────────────────────────────────────────────────────────────────
  const inputRef = useRef<TextInputInstance>(null);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<Tab>(TABS[0]);
  const [panel, setPanel] = useState<'query' | 'place'>('query');
  const [placeMode, setPlaceMode] = useState<PlaceMode>('area');
  const [recent, setRecent] = useState<string[]>([]);
  const [layerHeight, setLayerHeight] = useState(0);

  useEffect(() => {
    if (visible) loadRecentSearches().then(setRecent);
  }, [visible]);

  const index = useSearchIndex(mounted);
  const deferredQuery = useDeferredValue(query);
  const trimmed = deferredQuery.trim();
  const intent = useMemo(() => parseIntent(deferredQuery), [deferredQuery]);

  // People and organisations: the server knows them all (and their usernames).
  const accountQuery = intent.terms.join(' ');
  const accounts = useQuery({
    queryKey: ['search', 'accounts', accountQuery],
    queryFn: () => searchAccounts(accountQuery, 'all', null),
    enabled: mounted && accountQuery.length >= 2,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });

  const placeAgs = useMemo(() => {
    if (!scope.enabled || placeMode === 'all') return null;
    return placeMode === 'home' ? scope.ags.slice(0, 1) : scope.ags;
  }, [scope.enabled, scope.ags, placeMode]);

  const today = useMemo(() => ymd(new Date()), [mounted]); // eslint-disable-line react-hooks/exhaustive-deps

  const hits = useMemo<SearchHit[]>(() => {
    if (!trimmed) return [];
    const opts = { kinds: tab.kinds, placeAgs, today };
    const local = rank(index.docs, intent, { ...opts, limit: 40 });
    const people: SearchHit[] = [];
    if (accountQuery.length >= 2) {
      (accounts.data ?? []).forEach((a, i) => {
        const doc: SearchDoc = buildDoc({
          kind: a.accountType === 'organisation' ? 'org' : 'person',
          id: a.id,
          title: a.name,
          subtitle: [
            a.accountType === 'organisation' ? 'Organisation' : 'Person',
            a.username ? `@${a.username}` : null,
          ]
            .filter(Boolean)
            .join(' · '),
          image: a.avatarUrl,
          href:
            a.accountType === 'organisation' || !a.username
              ? { pathname: '/account/[id]', params: { id: a.id } }
              : { pathname: '/user/[username]', params: { username: a.username } },
          fields: [{ text: a.username, weight: 0.9 }],
        });
        // The server matched it (maybe by a field we don't have): keep it, ranked by our scorer.
        const s = scoreDoc(doc, intent, opts) || (opts.kinds && !opts.kinds.includes(doc.kind) ? 0 : 0.3 - i * 0.01);
        if (s > 0) people.push({ doc, score: s });
      });
    }
    return [...local, ...people].sort((a, b) => b.score - a.score).slice(0, 40);
  }, [trimmed, tab, placeAgs, today, index.docs, intent, accountQuery, accounts.data]);

  const suggestions = useMemo(
    () => (query.trim() ? completions(query, index.docs, index.vocab, 3) : []),
    [query, index.docs, index.vocab]
  );
  const correction = useMemo(
    () => (trimmed && hits.length === 0 ? didYouMean(intent, index.vocab) : null),
    [trimmed, hits.length, intent, index.vocab]
  );

  // ── actions ──────────────────────────────────────────────────────────────
  const close = useCallback(() => {
    Keyboard.dismiss();
    clearOnHide.current = true;
    onClose();
  }, [onClose]);

  // Leaving for a result keeps the query, so Explore can reopen the search on back.
  const leaveFor = useCallback(() => {
    Keyboard.dismiss();
    if (onNavigate) onNavigate();
    else close();
  }, [onNavigate, close]);

  const remember = useCallback((q: string) => setRecent((list) => rememberSearch(list, q)), []);

  const open = (hit: SearchHit) => {
    Haptics.selectionAsync().catch(() => {});
    remember(query);
    logSearch(query.trim(), hits.length);
    leaveFor();
    router.push(hit.doc.href as Href);
  };

  const ask = (text: string) => {
    remember(text);
    askAssistant(text);
    close();
    goToTab('search', pathname);
  };

  const submit = () => {
    const q = query.trim();
    if (!q) {
      inputRef.current?.focus();
      return;
    }
    remember(q);
    logSearch(q, hits.length);
    // A question with nothing to show: the assistant answers it.
    if (intent.question && hits.length === 0 && canAsk) {
      ask(q);
      return;
    }
    Keyboard.dismiss();
  };

  const pickQuery = (q: string) => {
    Haptics.selectionAsync().catch(() => {});
    setQuery(q);
    setPanel('query');
    inputRef.current?.focus();
  };

  // ── render ───────────────────────────────────────────────────────────────
  if (!mounted) return null;

  // How much of THIS window the keyboard covers: Android may already have shrunk the modal
  // window for it (then the overlap is ~0), iOS never does.
  const keyboardTop = Dimensions.get('screen').height - keyboard;
  const overlap = keyboard > 0 && layerHeight > 0 ? Math.max(0, layerHeight - keyboardTop) : keyboard;
  const cardBottom = keyboard > 0 ? overlap + 12 : insets.bottom + 20;
  const frost = isDark ? 'rgba(10,10,10,0.72)' : 'rgba(245,245,244,0.78)';
  const placeLabel =
    placeMode === 'all' ? 'Überall' : placeMode === 'home' ? scope.label : `${scope.label} und Umgebung`;

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={close}
      onShow={() => {
        setTimeout(() => inputRef.current?.focus(), Platform.OS === 'ios' ? 0 : 80);
      }}
    >
      {/* Blurred page behind. Android can't blur another window, so it gets a dense frost. */}
      <Animated.View style={[StyleSheet.absoluteFill, backdropStyle]}>
        {Platform.OS === 'ios' ? (
          <BlurView style={StyleSheet.absoluteFill} intensity={40} tint={isDark ? 'dark' : 'light'} />
        ) : null}
        <View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: Platform.OS === 'ios' ? (isDark ? 'rgba(0,0,0,0.35)' : 'rgba(245,245,244,0.4)') : frost },
          ]}
        />
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Suche schließen" />
      </Animated.View>

      <View
        style={[styles.layer, { paddingTop: insets.top + 6, paddingBottom: cardBottom }]}
        pointerEvents="box-none"
        onLayout={(e) => setLayerHeight(e.nativeEvent.layout.height)}
      >
        {/* Close · kind tabs · search button */}
        <Animated.View style={[styles.header, headerStyle]}>
          <Pressable onPress={close} hitSlop={10} style={styles.headerIcon} accessibilityRole="button" accessibilityLabel="Schließen">
            <Feather name="x" size={24} color={colors.textPrimary} />
          </Pressable>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabs}
            style={styles.tabsScroll}
            keyboardShouldPersistTaps="always"
          >
            {TABS.map((t) => {
              const active = t.key === tab.key;
              return (
                <Pressable
                  key={t.key}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setTab(t);
                  }}
                  style={styles.tab}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                >
                  <Text
                    style={[
                      styles.tabText,
                      { color: active ? colors.textPrimary : colors.textSecondary },
                      active && styles.tabTextActive,
                    ]}
                  >
                    {t.label}
                  </Text>
                  <View style={[styles.tabLine, { backgroundColor: active ? colors.textPrimary : 'transparent' }]} />
                </Pressable>
              );
            })}
          </ScrollView>
          <Pressable
            onPress={submit}
            style={({ pressed }) => [styles.searchButton, { backgroundColor: colors.primary }, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Suchen"
          >
            <Feather name="search" size={22} color={colors.primaryForeground} />
          </Pressable>
        </Animated.View>

        {/* The card */}
        <Animated.View
          style={[styles.card, { backgroundColor: colors.background, borderColor: colors.border }, cardStyle]}
        >
          <View style={[styles.field, { backgroundColor: colors.surface }]}>
            <Feather name="search" size={19} color={colors.textSecondary} />
            <TextInput
              ref={inputRef}
              value={query}
              onChangeText={(t) => {
                setQuery(t);
                if (panel !== 'query') setPanel('query');
              }}
              onFocus={() => setPanel('query')}
              onSubmitEditing={submit}
              placeholder="Alles durchsuchen …"
              placeholderTextColor={colors.textTertiary}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
              style={[styles.input, { color: colors.textPrimary }]}
              accessibilityLabel="Suchbegriff"
            />
            {query.length > 0 ? (
              <Pressable onPress={() => pickQuery('')} hitSlop={10} accessibilityLabel="Eingabe löschen">
                <Feather name="x" size={20} color={colors.textSecondary} />
              </Pressable>
            ) : null}
          </View>

          {scope.enabled ? (
            <Pressable
              onPress={() => {
                Keyboard.dismiss();
                setPanel(panel === 'place' ? 'query' : 'place');
              }}
              style={[
                styles.field,
                styles.fieldGap,
                { backgroundColor: colors.surface },
                panel === 'place' && { borderColor: colors.textPrimary, borderWidth: 1.5 },
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Ort: ${placeLabel}. Ändern`}
            >
              <Feather name="map-pin" size={19} color={colors.textSecondary} />
              <Text numberOfLines={1} style={[styles.input, styles.placeText, { color: colors.textPrimary }]}>
                {placeLabel}
              </Text>
              <Feather name={panel === 'place' ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textSecondary} />
            </Pressable>
          ) : null}

          {panel === 'query' && trimmed && intent.understood.length ? (
            <View style={styles.understood}>
              <Feather name="zap" size={13} color={colors.textSecondary} />
              <Text style={[styles.understoodText, { color: colors.textSecondary }]} numberOfLines={1}>
                {intent.understood.join(' · ')}
              </Text>
            </View>
          ) : null}

          <ScrollView
            style={styles.list}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
          >
            {panel === 'place' ? (
              <PlacePanel
                mode={placeMode}
                home={scope.label}
                onPick={(m) => {
                  setPlaceMode(m);
                  setPanel('query');
                }}
                onEdit={() => {
                  leaveFor();
                  router.push('/settings/place' as Href);
                }}
              />
            ) : !query.trim() ? (
              <>
                {recent.length ? (
                  <View style={styles.block}>
                    {recent.map((r) => (
                      <Row
                        key={r}
                        icon="clock"
                        label={r}
                        onPress={() => pickQuery(r)}
                        trailing={
                          <Pressable
                            onPress={() => setRecent((list) => forgetSearch(list, r))}
                            hitSlop={12}
                            accessibilityLabel={`${r} aus dem Verlauf entfernen`}
                          >
                            <Feather name="x" size={20} color={colors.textSecondary} />
                          </Pressable>
                        }
                      />
                    ))}
                  </View>
                ) : null}
                <Text style={[styles.blockTitle, { color: colors.textSecondary }]}>Probier mal</Text>
                <View style={styles.ideas}>
                  {IDEAS.map((idea) => (
                    <Pressable
                      key={idea}
                      onPress={() => pickQuery(idea)}
                      style={({ pressed }) => [styles.idea, { borderColor: colors.border }, pressed && styles.pressed]}
                    >
                      <Text style={[styles.ideaText, { color: colors.textPrimary }]}>{idea}</Text>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : (
              <>
                {suggestions.map((s) => (
                  <Row key={`s:${s}`} icon="search" label={s} query={query} onPress={() => pickQuery(s)} />
                ))}

                {canAsk && intent.question ? <AskRow text={query.trim()} onPress={() => ask(query.trim())} first /> : null}

                {hits.length ? (
                  <View style={styles.block}>
                    {suggestions.length ? <View style={[styles.divider, { backgroundColor: colors.border }]} /> : null}
                    {hits.map((h) => (
                      <ResultRow key={h.doc.key} hit={h} query={deferredQuery} onPress={() => open(h)} />
                    ))}
                  </View>
                ) : index.ready ? (
                  <View style={styles.empty}>
                    <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
                      Nichts gefunden{tab.kinds ? ` unter „${tab.label}“` : ''}
                    </Text>
                    {correction ? (
                      <Pressable onPress={() => pickQuery(correction)} hitSlop={6}>
                        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                          Meintest du <Text style={[styles.bold, { color: colors.textPrimary }]}>{correction}</Text>?
                        </Text>
                      </Pressable>
                    ) : tab.kinds ? (
                      <Pressable onPress={() => setTab(TABS[0])} hitSlop={6}>
                        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>In allen Bereichen suchen</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : (
                  <Text style={[styles.loading, { color: colors.textSecondary }]}>Suche läuft …</Text>
                )}

                {canAsk && !intent.question ? <AskRow text={query.trim()} onPress={() => ask(query.trim())} /> : null}
              </>
            )}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

// ── pieces ───────────────────────────────────────────────────────────────────

function Highlighted({ text, query, style, boldColor }: { text: string; query?: string; style: any; boldColor: string }) {
  const ranges = query ? highlightRanges(text, query) : [];
  if (!ranges.length) {
    return (
      <Text style={style} numberOfLines={1}>
        {text}
      </Text>
    );
  }
  const parts: React.ReactNode[] = [];
  let at = 0;
  ranges.forEach(([s, e], i) => {
    if (s > at) parts.push(text.slice(at, s));
    parts.push(
      <Text key={i} style={[styles.bold, { color: boldColor }]}>
        {text.slice(s, e)}
      </Text>
    );
    at = e;
  });
  if (at < text.length) parts.push(text.slice(at));
  return (
    <Text style={style} numberOfLines={1}>
      {parts}
    </Text>
  );
}

function Row({
  icon,
  label,
  query,
  onPress,
  trailing,
}: {
  icon: keyof typeof Feather.glyphMap;
  label: string;
  query?: string;
  onPress: () => void;
  trailing?: React.ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityRole="button">
      <Feather name={icon} size={21} color={colors.textSecondary} />
      <View style={styles.rowBody}>
        <Highlighted text={label} query={query} style={[styles.rowLabel, { color: colors.textPrimary }]} boldColor={colors.textPrimary} />
      </View>
      {trailing}
    </Pressable>
  );
}

function AskRow({ text, onPress, first }: { text: string; onPress: () => void; first?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.ask,
        { borderColor: colors.border },
        first ? styles.askFirst : styles.askLast,
        pressed && styles.pressed,
      ]}
      accessibilityRole="button"
      accessibilityLabel={`Ortis fragen: ${text}`}
    >
      <View style={[styles.thumb, styles.thumbIcon, { backgroundColor: colors.primary }]}>
        <Feather name="message-circle" size={20} color={colors.primaryForeground} />
      </View>
      <View style={styles.rowBody}>
        <Text style={[styles.rowLabel, styles.bold, { color: colors.textPrimary }]}>Ortis fragen</Text>
        <Text style={[styles.rowSub, { color: colors.textSecondary }]} numberOfLines={1}>
          „{text}“
        </Text>
      </View>
      <Feather name="arrow-up-right" size={20} color={colors.textSecondary} />
    </Pressable>
  );
}

function ResultRow({ hit, query, onPress }: { hit: SearchHit; query: string; onPress: () => void }) {
  const { colors } = useTheme();
  const { doc } = hit;
  const round = doc.kind === 'person' || doc.kind === 'org';
  const illustration: ImageSourcePropType | undefined = doc.kind === 'page' ? pageIllustration(doc.id) : undefined;
  const [failed, setFailed] = useState(false);
  const showImage = !failed && (illustration || doc.image);

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={[doc.title, doc.subtitle].filter(Boolean).join(', ')}
    >
      {showImage ? (
        <Image
          source={illustration ? (illustration as number) : { uri: doc.image as string }}
          style={[styles.thumb, round && styles.thumbRound, { backgroundColor: colors.surface }]}
          contentFit={illustration ? 'contain' : 'cover'}
          transition={120}
          onError={() => setFailed(true)}
        />
      ) : (
        <View style={[styles.thumb, styles.thumbIcon, round && styles.thumbRound, { backgroundColor: colors.surface }]}>
          <Feather name={KIND_ICON[doc.kind]} size={20} color={colors.textSecondary} />
        </View>
      )}
      <View style={styles.rowBody}>
        <Highlighted text={doc.title} query={query} style={[styles.rowLabel, { color: colors.textPrimary }]} boldColor={colors.textPrimary} />
        {doc.subtitle ? (
          <Text style={[styles.rowSub, { color: colors.textSecondary }]} numberOfLines={1}>
            {doc.subtitle}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

function PlacePanel({
  mode,
  home,
  onPick,
  onEdit,
}: {
  mode: PlaceMode;
  home: string;
  onPick: (m: PlaceMode) => void;
  onEdit: () => void;
}) {
  const { colors } = useTheme();
  const options: { mode: PlaceMode; icon: keyof typeof Feather.glyphMap; label: string }[] = [
    { mode: 'area', icon: 'navigation', label: `${home} und Umgebung` },
    { mode: 'home', icon: 'home', label: `Nur ${home}` },
    { mode: 'all', icon: 'globe', label: 'Überall' },
  ];
  return (
    <View style={styles.block}>
      {options.map((o) => (
        <Row
          key={o.mode}
          icon={o.icon}
          label={o.label}
          onPress={() => onPick(o.mode)}
          trailing={mode === o.mode ? <Feather name="check" size={20} color={colors.textPrimary} /> : null}
        />
      ))}
      <Row icon="map-pin" label="Heimatort ändern …" onPress={onEdit} />
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
    paddingRight: 16,
    height: 64,
  },
  headerIcon: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabsScroll: {
    flex: 1,
    marginHorizontal: 4,
  },
  tabs: {
    alignItems: 'center',
    paddingHorizontal: 8,
    gap: 18,
  },
  tab: {
    paddingTop: 10,
    alignItems: 'center',
  },
  tabText: {
    fontFamily: fontFamily.medium,
    fontSize: 16,
  },
  tabTextActive: {
    fontFamily: fontFamily.semiBold,
  },
  tabLine: {
    marginTop: 6,
    height: 2,
    alignSelf: 'stretch',
    borderRadius: 1,
  },
  searchButton: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    flex: 1,
    marginTop: 14,
    marginHorizontal: 14,
    borderRadius: 28,
    borderWidth: StyleSheet.hairlineWidth,
    paddingTop: 16,
    paddingHorizontal: 14,
    overflow: 'hidden',
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 52,
    borderRadius: 26,
    paddingHorizontal: 18,
    gap: 12,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  fieldGap: {
    marginTop: 10,
  },
  input: {
    flex: 1,
    fontFamily: fontFamily.regular,
    fontSize: 17,
    padding: 0,
  },
  placeText: {
    fontFamily: fontFamily.medium,
  },
  understood: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingTop: 10,
  },
  understoodText: {
    flex: 1,
    fontFamily: fontFamily.medium,
    fontSize: 13,
  },
  list: {
    flex: 1,
    marginTop: 6,
  },
  listContent: {
    paddingBottom: 20,
  },
  block: {
    paddingTop: 4,
  },
  blockTitle: {
    fontFamily: fontFamily.medium,
    fontSize: 13,
    marginTop: 16,
    marginBottom: 10,
    marginHorizontal: 8,
  },
  ideas: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 4,
  },
  idea: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    justifyContent: 'center',
  },
  ideaText: {
    fontFamily: fontFamily.medium,
    fontSize: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 56,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
  },
  rowLabel: {
    fontFamily: fontFamily.regular,
    fontSize: 16,
  },
  rowSub: {
    fontFamily: fontFamily.regular,
    fontSize: 13,
    marginTop: 2,
  },
  bold: {
    fontFamily: fontFamily.semiBold,
  },
  thumb: {
    width: 44,
    height: 44,
    borderRadius: 10,
  },
  thumbRound: {
    borderRadius: 22,
  },
  thumbIcon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 8,
    marginVertical: 6,
  },
  ask: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 8,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1,
  },
  askFirst: {
    marginTop: 6,
    marginBottom: 6,
  },
  askLast: {
    marginTop: 14,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 28,
    gap: 8,
  },
  emptyTitle: {
    fontFamily: fontFamily.semiBold,
    fontSize: 16,
  },
  emptyText: {
    fontFamily: fontFamily.regular,
    fontSize: 15,
  },
  loading: {
    fontFamily: fontFamily.regular,
    fontSize: 15,
    textAlign: 'center',
    paddingVertical: 28,
  },
  pressed: {
    opacity: 0.6,
  },
});
