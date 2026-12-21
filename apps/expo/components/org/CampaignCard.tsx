// Open Unterstützen-Aktionen on an organisation's profile: progress bar and amount; tap opens the Aktion.
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { euroShort, fetchOrgCampaigns, type Campaign } from '@/lib/org-campaigns';

const ILLUSTRATION = require('@/assets/illustration/campaign.webp');

export function CampaignProgress({ campaign: c }: { campaign: Campaign }) {
  const { colors } = useTheme();
  return (
    <View style={styles.progress}>
      <View style={[styles.track, { backgroundColor: colors.border }]}>
        <View style={[styles.fill, { backgroundColor: colors.primary, width: `${Math.max(c.percent, c.raised_cents ? 2 : 0)}%` }]} />
      </View>
      <Text style={[styles.meta, { color: colors.textSecondary }]}>
        <Text style={[styles.metaStrong, { color: colors.textPrimary }]}>{euroShort(c.raised_cents)}</Text>
        {` von ${euroShort(c.goal_cents)} · ${c.supporter_count} ${c.supporter_count === 1 ? 'Unterstützer:in' : 'Unterstützer:innen'}`}
        {c.days_left !== null && c.open ? ` · noch ${c.days_left} ${c.days_left === 1 ? 'Tag' : 'Tage'}` : ''}
      </Text>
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
          style={[styles.card, { backgroundColor: colors.surface }]}
        >
          <View style={styles.head}>
            <Image source={ILLUSTRATION} style={styles.icon} contentFit="contain" />
            <View style={styles.headText}>
              <Text style={[styles.kicker, { color: colors.textTertiary }]}>Aktion</Text>
              <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={2}>{c.title}</Text>
            </View>
          </View>
          <CampaignProgress campaign={c} />
          <Text style={[styles.cta, { color: colors.primary }]}>Unterstützen</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 10, marginTop: 12 },
  card: { borderRadius: 16, padding: 14, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 44, height: 44 },
  headText: { flex: 1 },
  kicker: { fontSize: 12, fontFamily: 'MonaSans-Medium' },
  title: { fontSize: 16, fontFamily: 'MonaSans-SemiBold' },
  progress: { gap: 6 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4 },
  meta: { fontSize: 13, fontFamily: 'MonaSans-Regular' },
  metaStrong: { fontFamily: 'MonaSans-SemiBold' },
  cta: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
});
