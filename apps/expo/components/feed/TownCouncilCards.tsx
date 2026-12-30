import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { formatDate } from '@/lib/town-data';
import {
  formatCouncilDay,
  loadTownCouncil,
  type CouncilMeeting,
  type TownCouncil,
  type TownCouncilState,
} from '@/lib/town-council';

const COLLAPSED_PAPERS = 4;

type Props = { active: boolean; ags: string; refreshCount: number };

const open = (url: string) => void Linking.openURL(url).catch(() => {});

/**
 * "Nächste Sitzung" and "Aus dem Rat" at the top of "<Ort> in Zahlen". Renders nothing until
 * there is council data the signed-in person may see. A paper is never presented as a decision.
 */
export default function TownCouncilCards({ active, ags, refreshCount }: Props) {
  const { colors } = useTheme();
  const [state, setState] = useState<TownCouncilState>({ kind: 'hidden' });
  /** "<ags>:<refreshCount>" of the last request; an answer for another town is dropped. */
  const requested = useRef<string | null>(null);

  const load = useCallback(async (forAgs: string) => {
    const next = await loadTownCouncil(forAgs);
    if (requested.current?.split(':')[0] !== forAgs) return;
    // A failed refresh keeps the cards that are already there.
    setState((prev) => (next.kind === 'error' && prev.kind === 'ready' ? prev : next));
  }, []);

  useEffect(() => {
    const key = `${ags}:${refreshCount}`;
    if (!active || requested.current === key) return;
    if (requested.current?.split(':')[0] !== ags) setState({ kind: 'hidden' });
    requested.current = key;
    void load(ags);
  }, [active, ags, refreshCount, load]);

  if (state.kind === 'hidden') return null;

  if (state.kind === 'error') {
    return (
      <View style={[styles.card, styles.single, { borderColor: colors.border, backgroundColor: colors.card }]}>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          Die Ratsdaten konnten gerade nicht geladen werden.
        </Text>
        <Pressable onPress={() => load(ags)} style={styles.action} accessibilityRole="button">
          <Text style={[styles.actionLabel, { color: colors.primary }]}>Erneut versuchen</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.cards}>
      <MeetingCard data={state.data} />
      {state.data.papers.length > 0 && <PapersCard key={state.data.ags} data={state.data} />}
    </View>
  );
}

function MeetingCard({ data }: { data: TownCouncil }) {
  const { colors } = useTheme();
  const { next_meeting: next, last_meeting: last } = data;
  return (
    <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.card }]}>
      <Header icon="calendar-outline" title="Nächste Sitzung" />
      {next ? (
        <Meeting meeting={next} />
      ) : (
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          Wir haben noch keinen neuen Termin gefunden.
        </Text>
      )}
      {!next && last && (
        <>
          <Text style={[styles.small, styles.gapTop, { color: colors.textSecondary }]}>Zuletzt</Text>
          <Meeting meeting={last} />
        </>
      )}
      <Sources data={data} />
    </View>
  );
}

function Meeting({ meeting }: { meeting: CouncilMeeting }) {
  const { colors } = useTheme();
  return (
    <Pressable onPress={() => open(meeting.url)} accessibilityRole="link">
      <Text style={[styles.date, { color: colors.textPrimary }]}>{formatCouncilDay(meeting.date)}</Text>
      <Text style={[styles.body, { color: colors.textPrimary }]}>{meeting.title}</Text>
      {meeting.topics.map((topic) => (
        <Text key={topic} numberOfLines={2} style={[styles.small, { color: colors.textSecondary }]}>
          • {topic}
        </Text>
      ))}
      <Text style={[styles.actionLabel, styles.gapTop, { color: colors.primary }]}>Zur Sitzung</Text>
    </Pressable>
  );
}

function PapersCard({ data }: { data: TownCouncil }) {
  const { colors } = useTheme();
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? data.papers : data.papers.slice(0, COLLAPSED_PAPERS);
  return (
    <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.card }]}>
      <Header icon="document-text-outline" title="Aus dem Rat" />
      {shown.map((paper, i) => (
        <Pressable
          key={paper.id}
          onPress={() => open(paper.url)}
          accessibilityRole="link"
          style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}
        >
          <Text numberOfLines={3} style={[styles.rowTitle, { color: colors.textPrimary }]}>
            {paper.title}
          </Text>
          {paper.date && (
            <Text style={[styles.small, { color: colors.textSecondary }]}>
              Beratung am {formatDate(paper.date)}
            </Text>
          )}
        </Pressable>
      ))}
      {data.papers.length > COLLAPSED_PAPERS && (
        <Pressable onPress={() => setExpanded((v) => !v)} style={styles.action} accessibilityRole="button">
          <Text style={[styles.actionLabel, { color: colors.primary }]}>
            {expanded ? 'Weniger anzeigen' : `Alle ${data.papers.length} anzeigen`}
          </Text>
        </Pressable>
      )}
      <Text style={[styles.small, { color: colors.textTertiary }]}>
        Das sind Vorlagen. Ob sie beschlossen wurden, steht in der Quelle.
      </Text>
      <Sources data={data} />
    </View>
  );
}

function Header({ icon, title }: { icon: React.ComponentProps<typeof Ionicons>['name']; title: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.header}>
      <Ionicons name={icon} size={16} color={colors.textSecondary} />
      <Text style={[styles.headerTitle, { color: colors.textSecondary }]}>{title}</Text>
    </View>
  );
}

/** Stadtstack condition: their data is always shown with its source links. */
function Sources({ data }: { data: TownCouncil }) {
  const { colors } = useTheme();
  const links = [...data.sources, data.provider];
  return (
    <View style={styles.sources}>
      <Text style={[styles.small, { color: colors.textTertiary }]}>Quelle: </Text>
      {links.map((s, i) => (
        <Pressable key={s.url} onPress={() => open(s.url)} accessibilityRole="link" hitSlop={6}>
          <Text style={[styles.small, styles.underline, { color: colors.textTertiary }]}>
            {s.label}
            {i < links.length - 1 ? ', ' : ''}
          </Text>
        </Pressable>
      ))}
      <Text style={[styles.small, { color: colors.textTertiary }]}>
        {` · Stand ${formatDate(data.fetched_at)}${data.stale ? ' (älterer Stand)' : ''}`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  cards: { gap: 12, marginBottom: 12 },
  card: { borderWidth: 1, borderRadius: 14, padding: 16, gap: 6 },
  single: { marginBottom: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 },
  headerTitle: { fontSize: 13, fontFamily: 'MonaSans-Medium' },
  date: { fontSize: 20, fontFamily: 'MonaSans-SemiBold' },
  body: { fontSize: 15, lineHeight: 21, fontFamily: 'MonaSans-Regular' },
  small: { fontSize: 12, lineHeight: 17, fontFamily: 'MonaSans-Regular' },
  row: { paddingVertical: 10, gap: 2 },
  rowTitle: { fontSize: 15, lineHeight: 20, fontFamily: 'MonaSans-Medium' },
  action: { minHeight: 44, justifyContent: 'center' },
  actionLabel: { fontSize: 15, fontFamily: 'MonaSans-Medium' },
  gapTop: { marginTop: 8 },
  sources: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 },
  underline: { textDecorationLine: 'underline' },
});
