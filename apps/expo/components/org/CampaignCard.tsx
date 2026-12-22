// Open Unterstützen-Aktionen on an organisation's profile, GoFundMe-style: a progress ring with the
// percentage, the raised amount large, goal and supporters below; tap opens the Aktion.
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { ProgressRing } from '@/components/org/OrgUI';
import { euroShort, fetchOrgCampaigns, type Campaign } from '@/lib/org-campaigns';

const coverOf = (c: Campaign): string | null => c.media?.find((m) => m.type === 'image')?.url ?? null;
const supportersLabel = (n: number) => `${n} ${n === 1 ? 'Unterstützer:in' : 'Unterstützer:innen'}`;

/** Ring + "320 € gesammelt" + "von 800 € · 12 Unterstützer:innen · noch 9 Tage". */
export function CampaignProgress({ campaign: c, size = 64 }: { campaign: Campaign; size?: number }) {
  const { colors } = useTheme();
  return (
    <View style={styles.progress}>
      <ProgressRing percent={c.percent} size={size} stroke={size > 70 ? 10 : 8}>
        <Text style={[styles.ringText, { color: colors.textPrimary, fontSize: size > 70 ? 16 : 13 }]}>{`${Math.round(c.percent)} %`}</Text>
      </ProgressRing>
      <View style={styles.progressText}>
        <Text style={[styles.raised, { color: colors.textPrimary, fontSize: size > 70 ? 24 : 20 }]}>
          {euroShort(c.raised_cents)} <Text style={[styles.raisedLabel, { color: colors.textSecondary }]}>gesammelt</Text>
        </Text>
        <Text style={[styles.meta, { color: colors.textSecondary }]}>
          {`von ${euroShort(c.goal_cents)} · ${supportersLabel(c.supporter_count)}`}
          {c.days_left !== null && c.open ? ` · noch ${c.days_left} ${c.days_left === 1 ? 'Tag' : 'Tage'}` : ''}
          {!c.open ? ' · beendet' : ''}
        </Text>
      </View>
    </View>
  );
}

export default function CampaignCard({ orgId }: { orgId: string }) {
  const router = useRouter();
  const { colors } = useTheme();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);

  useEffect(() => {
    let cancelled = false;
    void fetchOrgCampaigns(orgId).then((c) => { if (!cancelled) setCampaigns(c); });
    return () => { cancelled = true; };
  }, [orgId]);

  if (!campaigns.length) return null;
  return (
    <View style={styles.list}>
      {campaigns.map((c) => (
        <Pressable
          key={c.id}
          onPress={() => router.push({ pathname: '/aktion/[id]', params: { id: c.id } } as never)}
          accessibilityRole="button"
          accessibilityLabel={`Aktion ${c.title} unterstützen`}
          style={({ pressed }) => [styles.card, { backgroundColor: colors.surface, opacity: pressed ? 0.8 : 1 }]}
        >
          {coverOf(c) ? <Image source={{ uri: coverOf(c) ?? undefined }} style={styles.cover} contentFit="cover" /> : null}
          <Text style={[styles.kicker, { color: colors.textTertiary }]}>Aktion</Text>
          <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={2}>{c.title}</Text>
          <CampaignProgress campaign={c} />
          <View style={[styles.cta, { backgroundColor: colors.primary }]}>
            <Text style={[styles.ctaText, { color: colors.onPrimary }]}>Unterstützen</Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 10, marginTop: 12 },
  card: { borderRadius: 16, padding: 16, gap: 10 },
  cover: { height: 160, borderRadius: 12, marginBottom: 2 },
  kicker: { fontSize: 12, fontFamily: 'MonaSans-Medium' },
  title: { fontSize: 17, lineHeight: 22, fontFamily: 'MonaSans-SemiBold', marginTop: -6 },
  progress: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  progressText: { flex: 1, gap: 2 },
  ringText: { fontFamily: 'MonaSans-SemiBold' },
  raised: { fontFamily: 'MonaSansSemiCondensed-Bold' },
  raisedLabel: { fontSize: 14, fontFamily: 'MonaSans-Regular' },
  meta: { fontSize: 13, lineHeight: 18, fontFamily: 'MonaSans-Regular' },
  cta: { borderRadius: 999, paddingVertical: 11, alignItems: 'center', marginTop: 2 },
  ctaText: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
});
