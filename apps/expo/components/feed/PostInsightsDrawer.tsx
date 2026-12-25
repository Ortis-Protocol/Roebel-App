import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Polyline } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import BottomDrawer from '@/components/BottomDrawer';
import QuotedPostPreview from '@/components/feed/QuotedPostPreview';
import { useTheme } from '@/context/ThemeContext';
import { fetchPostInsights, type PostInsights } from '@/lib/supabase-posts';
import type { PostRecord } from '@/lib/types/feed';

type Props = {
  visible: boolean;
  onClose: () => void;
  /** The author's own post. */
  post: PostRecord | null;
  walletAddress: string;
};

type Range = 'day' | 'all';

const HOUR = 3_600_000;
const CHART_HEIGHT = 150;
const AXIS_WIDTH = 34;

const numberFormat = new Intl.NumberFormat('de-DE');
const percentFormat = new Intl.NumberFormat('de-DE', {
  style: 'percent',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/** Share of viewers who did something; "–" before anyone has seen the post. */
function rate(count: number, viewers: number): string {
  if (viewers <= 0) return '–';
  return percentFormat.format(Math.min(1, count / viewers));
}

/**
 * Running total of views between `from` and `to`. Views from before the
 * hourly log existed have no time, so they form the starting value.
 */
function cumulativePoints(insights: PostInsights, from: number, to: number, now: number) {
  const tracked = insights.series.reduce((sum, p) => sum + p.v, 0);
  let total = Math.max(0, insights.views - tracked);
  const points: { t: number; v: number }[] = [{ t: from, v: total }];
  for (const p of insights.series) {
    // A bucket counts for its whole hour: place it at the hour's end.
    const t = Math.min(new Date(p.t).getTime() + HOUR, now);
    if (t > to) break;
    total += p.v;
    points.push({ t: Math.max(t, from), v: total });
  }
  points.push({ t: Math.min(to, now), v: total });
  return { points, untracked: Math.max(0, insights.views - tracked) };
}

function ViewsChart({ insights, range, now }: { insights: PostInsights; range: Range; now: number }) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);

  const created = new Date(insights.created_at).getTime();
  const to = range === 'day' ? created + 24 * HOUR : Math.max(now, created + HOUR);
  const { points, untracked } = useMemo(
    () => cumulativePoints(insights, created, to, now),
    [insights, created, to, now],
  );
  const max = Math.max(1, points[points.length - 1].v);
  const plotWidth = Math.max(0, width - AXIS_WIDTH);
  const x = (t: number) => AXIS_WIDTH + ((t - created) / (to - created)) * plotWidth;
  const y = (v: number) => CHART_HEIGHT - 4 - (v / max) * (CHART_HEIGHT - 12);
  const polyline = points.map((p) => `${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');

  const spanHours = (to - created) / HOUR;
  const xLabels =
    range === 'day'
      ? ['0', '12 Std.', '24 Std.']
      : spanHours < 48
        ? ['0', `${Math.round(spanHours / 2)} Std.`, `${Math.round(spanHours)} Std.`]
        : ['0', `${Math.round(spanHours / 48)} T.`, `${Math.round(spanHours / 24)} T.`];

  return (
    <View>
      <View
        style={styles.chart}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessible
        accessibilityLabel={`Aufrufe im Zeitverlauf, insgesamt ${numberFormat.format(insights.views)}`}
      >
        {[max, Math.round(max / 2), 0].map((v, i) => (
          <Text
            key={i}
            style={[styles.axisLabel, { color: colors.textTertiary, top: y(v) - 8 }]}
          >
            {numberFormat.format(v)}
          </Text>
        ))}
        {width > 0 && (
          <Svg width={width} height={CHART_HEIGHT}>
            {[max, max / 2, 0].map((v, i) => (
              <Line
                key={i}
                x1={AXIS_WIDTH}
                x2={width}
                y1={y(v)}
                y2={y(v)}
                stroke={colors.border}
                strokeWidth={1}
              />
            ))}
            <Polyline
              points={polyline}
              fill="none"
              stroke={colors.textPrimary}
              strokeWidth={2.5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </Svg>
        )}
      </View>
      <View style={[styles.xLabels, { marginLeft: AXIS_WIDTH }]}>
        {xLabels.map((label, i) => (
          <Text key={i} style={[styles.xLabel, { color: colors.textTertiary }]}>
            {label}
          </Text>
        ))}
      </View>
      {untracked > 0 && (
        <Text style={[styles.note, { color: colors.textTertiary }]}>
          Der Verlauf wird erst seit Kurzem erfasst. {numberFormat.format(untracked)} frühere Aufrufe
          stehen als Startwert am Anfang.
        </Text>
      )}
    </View>
  );
}

/** Numbers for the author's own post: reach, reactions and views over time. */
export default function PostInsightsDrawer({ visible, onClose, post, walletAddress }: Props) {
  const { colors } = useTheme();
  return (
    <BottomDrawer visible={visible} onClose={onClose} snapPoint={0.9} contentPaddingHorizontal={0}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Statistik</Text>
      </View>
      {/* Mounted with the sheet, so every opening loads fresh numbers. */}
      {post ? <InsightsBody post={post} walletAddress={walletAddress} /> : null}
    </BottomDrawer>
  );
}

function InsightsBody({ post, walletAddress }: { post: PostRecord; walletAddress: string }) {
  const { colors } = useTheme();
  const [insights, setInsights] = useState<PostInsights | null>(null);
  // When the numbers were loaded: the right edge of the chart.
  const [loadedAt, setLoadedAt] = useState(0);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [range, setRange] = useState<Range>('day');
  const postId = post.id;

  useEffect(() => {
    let cancelled = false;
    fetchPostInsights(postId, walletAddress).then((data) => {
      if (cancelled) return;
      setInsights(data);
      setLoadedAt(Date.now());
      setState(data ? 'ready' : 'error');
    });
    return () => {
      cancelled = true;
    };
  }, [postId, walletAddress]);

  const tiles = insights
    ? [
        { label: 'Aufrufe', value: insights.views },
        { label: 'Personen', value: insights.viewers },
        { label: 'Likes', value: insights.likes },
        { label: 'Kommentare', value: insights.comments },
      ]
    : [];

  const rates: { label: string; icon: keyof typeof Ionicons.glyphMap; count: number }[] = insights
    ? [
        { label: 'Like-Rate', icon: 'heart-outline', count: insights.likes },
        { label: 'Kommentar-Rate', icon: 'chatbubble-outline', count: insights.comments },
        { label: 'Repost-Rate', icon: 'repeat-outline', count: insights.reposts },
        { label: 'Zitat-Rate', icon: 'chatbox-ellipses-outline', count: insights.quotes },
      ]
    : [];

  return (
    <>
      {state === 'loading' ? (
        <View style={styles.centered}>
          <ActivityIndicator color={colors.textSecondary} />
        </View>
      ) : state === 'error' || !insights ? (
        <View style={styles.centered}>
          <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
            Statistik konnte nicht geladen werden
          </Text>
          <Text style={[styles.note, { color: colors.textSecondary }]}>
            Prüfe deine Verbindung und öffne die Statistik erneut.
          </Text>
        </View>
      ) : (
        <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
          <QuotedPostPreview post={post} />

          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Überblick</Text>
          <View style={styles.tiles}>
            {tiles.map((tile) => (
              <View key={tile.label} style={[styles.tile, { backgroundColor: colors.surface }]}>
                <Text style={[styles.tileLabel, { color: colors.textSecondary }]}>{tile.label}</Text>
                <Text style={[styles.tileValue, { color: colors.textPrimary }]}>
                  {numberFormat.format(tile.value)}
                </Text>
              </View>
            ))}
          </View>

          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Aufrufe im Zeitverlauf</Text>
          <View style={styles.rangeRow}>
            {(
              [
                { key: 'day', label: 'Erste 24 Std.' },
                { key: 'all', label: 'Seit Veröffentlichung' },
              ] as { key: Range; label: string }[]
            ).map((r) => {
              const selected = r.key === range;
              return (
                <Pressable
                  key={r.key}
                  onPress={() => setRange(r.key)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  style={[
                    styles.rangeChip,
                    { borderColor: colors.border },
                    selected && { backgroundColor: colors.surface },
                  ]}
                >
                  <Text style={[styles.rangeChipText, { color: colors.textPrimary }]}>{r.label}</Text>
                </Pressable>
              );
            })}
          </View>
          {insights.views > 0 ? (
            <ViewsChart insights={insights} range={range} now={loadedAt} />
          ) : (
            <Text style={[styles.note, { color: colors.textSecondary }]}>
              Noch keine Aufrufe. Sobald jemand deinen Beitrag sieht, erscheint hier der Verlauf.
            </Text>
          )}

          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Reaktionen</Text>
          <Text style={[styles.note, { color: colors.textSecondary }]}>
            Anteil der Personen, die deinen Beitrag gesehen und darauf reagiert haben.
          </Text>
          {rates.map((r) => (
            <View key={r.label} style={styles.rateRow}>
              <View style={[styles.rateIcon, { backgroundColor: colors.surface }]}>
                <Ionicons name={r.icon} size={22} color={colors.textPrimary} />
              </View>
              <Text style={[styles.rateLabel, { color: colors.textPrimary }]}>{r.label}</Text>
              <Text style={[styles.rateValue, { color: colors.textPrimary }]}>
                {rate(r.count, insights.viewers)}
              </Text>
            </View>
          ))}
        </ScrollView>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    alignItems: 'center',
    paddingTop: 4,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: {
    fontSize: 17,
    fontFamily: 'MonaSans-Bold',
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 24,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 6,
  },
  emptyTitle: {
    fontSize: 17,
    fontFamily: 'MonaSans-SemiBold',
    textAlign: 'center',
  },
  sectionTitle: {
    fontSize: 18,
    fontFamily: 'MonaSans-Bold',
    marginTop: 28,
    marginBottom: 12,
  },
  tiles: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    borderRadius: 16,
    padding: 16,
    gap: 6,
  },
  tileLabel: {
    fontSize: 14,
    fontFamily: 'MonaSans-Medium',
  },
  tileValue: {
    fontSize: 24,
    fontFamily: 'MonaSans-Bold',
    fontVariant: ['tabular-nums'],
  },
  rangeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  rangeChip: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
    justifyContent: 'center',
  },
  rangeChipText: {
    fontSize: 14,
    fontFamily: 'MonaSans-SemiBold',
  },
  chart: {
    height: CHART_HEIGHT,
  },
  axisLabel: {
    position: 'absolute',
    left: 0,
    width: AXIS_WIDTH - 8,
    textAlign: 'right',
    fontSize: 12,
    fontFamily: 'MonaSans-Regular',
    fontVariant: ['tabular-nums'],
  },
  xLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  xLabel: {
    fontSize: 12,
    fontFamily: 'MonaSans-Regular',
  },
  note: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'MonaSans-Regular',
    marginTop: 8,
    textAlign: 'left',
  },
  rateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginTop: 16,
  },
  rateIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rateLabel: {
    flex: 1,
    fontSize: 16,
    fontFamily: 'MonaSans-SemiBold',
  },
  rateValue: {
    fontSize: 16,
    fontFamily: 'MonaSans-SemiBold',
    fontVariant: ['tabular-nums'],
  },
});
