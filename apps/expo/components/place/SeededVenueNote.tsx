import React, { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { useAccount } from '@/context/AccountContext';
import { useRequireAuth } from '@/context/AuthGateContext';
import { fontFamily } from '@/constants/theme';
import { removalMailto, type VenueTable } from '@/lib/listings';
import { checkListingVerified } from '@/lib/listing-verification';

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

type Props = {
  table: VenueTable;
  venue: { id: string; name: string; status: string; account_id?: string | null; source_url?: string | null };
};

/**
 * Who looks after a restaurant or business entry (OSP-19):
 *   seeded  → collected from a public source, with the source and "Bist du das?"
 *   claimed → run by the business; the verified mark only after the four checks of the protocol
 * Entries that were always run by their owner show nothing.
 */
export default function SeededVenueNote({ table, venue }: Props) {
  const { colors } = useTheme();
  const router = useRouter();
  const requireAuth = useRequireAuth();
  const { ownedAccounts } = useAccount();
  const { status, account_id: accountId, source_url: sourceUrl } = venue;
  // The entry the check succeeded for, so a mark never carries over to another entry.
  const [verifiedKey, setVerifiedKey] = useState<string | null>(null);
  const key = `${sourceUrl}|${accountId}`;
  const verified = verifiedKey === key;

  useEffect(() => {
    if (status !== 'claimed' || !accountId || !sourceUrl) return;
    let cancelled = false;
    checkListingVerified(sourceUrl, accountId).then((ok) => !cancelled && setVerifiedKey(ok ? key : null));
    return () => {
      cancelled = true;
    };
  }, [status, accountId, sourceUrl, key]);

  if (status !== 'seeded' && status !== 'claimed') return null;
  const mine = !!accountId && ownedAccounts.some((a) => a.id === accountId);
  const openClaim = () =>
    requireAuth(() => router.push({ pathname: '/listing/claim', params: { table, id: venue.id, name: venue.name } } as any));

  const source = sourceUrl ? (
    <Pressable
      onPress={() => Linking.openURL(sourceUrl)}
      hitSlop={8}
      accessibilityRole="link"
      accessibilityLabel={`Quelle öffnen: ${hostOf(sourceUrl)}`}
      style={({ pressed }) => pressed && styles.pressed}
    >
      <Text style={[styles.link, { color: colors.textSecondary }]}>Quelle: {hostOf(sourceUrl)}</Text>
    </Pressable>
  ) : null;

  const row = (label: string, onPress: () => void) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.row, { borderTopColor: colors.border }, pressed && styles.pressed]}
    >
      <Text style={[styles.rowLabel, { color: colors.textPrimary }]}>{label}</Text>
      <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
    </Pressable>
  );

  if (status === 'claimed') {
    return (
      <View style={[styles.box, { backgroundColor: colors.surfaceSecondary }]}>
        <View style={styles.titleRow}>
          {verified ? <Ionicons name="checkmark-circle" size={16} color={colors.primary} /> : null}
          <Text style={[styles.title, { color: colors.textPrimary }]}>{verified ? 'Verifizierter Betrieb' : 'Vom Betrieb gepflegt'}</Text>
        </View>
        {source}
        {mine
          ? row('Eintrag bearbeiten', () => router.push({ pathname: '/listing/profile', params: { account: accountId } } as any))
          : row('Ist das dein Betrieb?', openClaim)}
      </View>
    );
  }

  return (
    <View style={[styles.box, { backgroundColor: colors.surfaceSecondary }]}>
      <Text style={[styles.title, { color: colors.textPrimary }]}>Automatisch erstellt</Text>
      <Text style={[styles.body, { color: colors.textSecondary }]}>
        Dieser Eintrag stammt aus öffentlichen Angaben und wird nicht vom Betrieb gepflegt. Angaben können veraltet sein.
      </Text>
      {source}
      {row('Bist du das? Eintrag übernehmen', openClaim)}
      <Pressable
        onPress={() => Linking.openURL(removalMailto(venue.name, sourceUrl))}
        hitSlop={8}
        accessibilityRole="link"
        style={({ pressed }) => pressed && styles.pressed}
      >
        <Text style={[styles.link, { color: colors.textSecondary }]}>Eintrag entfernen lassen</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 12, padding: 12, gap: 6 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 14, fontFamily: fontFamily.semiBold },
  body: { fontSize: 13, lineHeight: 18, fontFamily: fontFamily.regular },
  link: { fontSize: 13, fontFamily: fontFamily.medium, textDecorationLine: 'underline' },
  row: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44,
    borderTopWidth: StyleSheet.hairlineWidth, marginTop: 4,
  },
  rowLabel: { fontSize: 14, fontFamily: fontFamily.semiBold },
  pressed: { opacity: 0.6 },
});
