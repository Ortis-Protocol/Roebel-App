// "Unterstützt von" on an organisation's profile, and "Wir unterstützen" on a business that is listed
// as someone's sponsor. Logo tiles; tap opens the linked Ortis profile or else the sponsor's website.
import React, { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { fetchSponsors, fetchSupportedOrgs, initials, type Sponsor, type SupportedOrg } from '@/lib/org-sponsors';

function Logo({ name, url, size }: { name: string; url: string | null; size: number }) {
  const { colors } = useTheme();
  return url ? (
    <Image source={{ uri: url }} style={{ width: size, height: size, borderRadius: size / 4 }} contentFit="cover" />
  ) : (
    <View style={[styles.initials, { width: size, height: size, borderRadius: size / 4, backgroundColor: colors.border }]}>
      <Text style={[styles.initialsText, { color: colors.textPrimary, fontSize: size / 2.8 }]}>{initials(name)}</Text>
    </View>
  );
}

export function SponsorsSection({ orgId }: { orgId: string }) {
  const router = useRouter();
  const { colors } = useTheme();
  const [sponsors, setSponsors] = useState<Sponsor[]>([]);

  useEffect(() => {
    let cancelled = false;
    void fetchSponsors(orgId).then((s) => { if (!cancelled) setSponsors(s); });
    return () => { cancelled = true; };
  }, [orgId]);

  if (!sponsors.length) return null;
  const open = (s: Sponsor) => {
    if (s.sponsor_account_id) router.push({ pathname: '/account/[id]', params: { id: s.sponsor_account_id } } as never);
    else if (s.website_url) void Linking.openURL(s.website_url);
  };
  return (
    <View style={styles.section}>
      <Text style={[styles.title, { color: colors.textPrimary }]}>Unterstützt von</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {sponsors.map((s) => (
          <Pressable key={s.id} onPress={() => open(s)} disabled={!s.sponsor_account_id && !s.website_url}
            accessibilityRole={s.sponsor_account_id || s.website_url ? 'link' : undefined} style={styles.tile}>
            <Logo name={s.name} url={s.logo_url} size={56} />
            <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={2}>{s.name}</Text>
            {s.perk ? <Text style={[styles.perk, { color: colors.primary }]} numberOfLines={2}>{s.perk}</Text> : null}
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

export function SupportedOrgsRow({ accountId, inset = 20 }: { accountId: string; inset?: number }) {
  const router = useRouter();
  const { colors } = useTheme();
  const [orgs, setOrgs] = useState<SupportedOrg[]>([]);

  useEffect(() => {
    let cancelled = false;
    void fetchSupportedOrgs(accountId).then((o) => { if (!cancelled) setOrgs(o); });
    return () => { cancelled = true; };
  }, [accountId]);

  if (!orgs.length) return null;
  return (
    <View style={[styles.supported, { paddingHorizontal: inset }]}>
      <Text style={[styles.supportedLabel, { color: colors.textSecondary }]}>Wir unterstützen</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {orgs.map((o) => (
          <Pressable key={o.id} onPress={() => router.push({ pathname: '/account/[id]', params: { id: o.id } } as never)}
            accessibilityRole="link" style={[styles.chip, { backgroundColor: colors.surface }]}>
            <Logo name={o.name} url={o.logo_url} size={22} />
            <Text style={[styles.chipText, { color: colors.textPrimary }]} numberOfLines={1}>{o.name}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 6, gap: 10 },
  title: { fontSize: 18, fontFamily: 'MonaSansSemiCondensed-Bold' },
  row: { gap: 14, paddingRight: 8 },
  tile: { width: 84, alignItems: 'center', gap: 6 },
  initials: { alignItems: 'center', justifyContent: 'center' },
  initialsText: { fontFamily: 'MonaSans-SemiBold' },
  name: { fontSize: 12, lineHeight: 15, textAlign: 'center', fontFamily: 'MonaSans-Medium' },
  perk: { fontSize: 11, lineHeight: 14, textAlign: 'center', fontFamily: 'MonaSans-SemiBold' },
  supported: { paddingTop: 4, paddingBottom: 8, gap: 6 },
  supportedLabel: { fontSize: 13, fontFamily: 'MonaSans-Medium' },
  chips: { gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingLeft: 4, paddingRight: 12, paddingVertical: 4, maxWidth: 220 },
  chipText: { fontSize: 13, fontFamily: 'MonaSans-SemiBold' },
});
