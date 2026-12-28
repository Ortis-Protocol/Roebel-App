// Successor: someone asks you to take over an organisation. Shows who asks, their note and what
// taking over means; Annehmen makes you owner right away, Ablehnen tells the owner. The owner who
// asked sees the same page with the current state (they land here from the answer push).
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { DetailSkeleton } from '@/components/org/OrgUI';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useActiveAccount } from 'thirdweb/react';
import { useTheme } from '@/context/ThemeContext';
import { useAccount } from '@/context/AccountContext';
import { acceptHandover, daysLeft, declineHandover, viewHandover, FROM_AFTER_LABEL, type HandoverView } from '@/lib/org-handover';
import HandoverSafeStep from '@/components/org/HandoverSafeStep';
import ChevronLeftIcon from '@/assets/icons/chevron-left.svg';

const ILLUSTRATION = require('@/assets/illustration/org-handover.webp');

const STATUS_TEXT: Record<string, string> = {
  accepted: 'Angenommen. Die Inhaberschaft ist übergeben.',
  declined: 'Abgelehnt.',
  cancelled: 'Diese Anfrage wurde zurückgezogen.',
  expired: 'Diese Anfrage ist abgelaufen.',
};

export default function HandoverScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const signer = useActiveAccount();
  const { refreshAccounts, switchAccount } = useAccount();
  const [view, setView] = useState<HandoverView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);

  const load = useCallback(async () => {
    if (!signer || !id) return;
    const r = await viewHandover(signer, id);
    if (!r.ok) { setError(r.message); return; }
    setError(null);
    setView(r.data);
  }, [signer, id]);
  useEffect(() => { void load(); }, [load]);

  const orgName = view?.org?.name ?? 'die Organisation';
  const fromName = view?.from.username ?? 'Jemand';

  const accept = () => {
    if (!signer || !id) return;
    Alert.alert(`${orgName} übernehmen?`, 'Du wirst Inhaber und kannst alles verwalten.', [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Übernehmen', onPress: async () => {
          setBusy('accept');
          const r = await acceptHandover(signer, id);
          if (!r.ok) { setBusy(null); Alert.alert('Nicht möglich', r.message); await load(); return; }
          await refreshAccounts();
          await switchAccount(r.data.org_account_id).catch(() => undefined);
          setBusy(null);
          await load();
        },
      },
    ]);
  };

  const decline = () => {
    if (!signer || !id) return;
    Alert.alert('Ablehnen?', `${fromName} bekommt Bescheid, dass du nicht übernimmst.`, [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Ablehnen', style: 'destructive', onPress: async () => {
          setBusy('decline');
          const r = await declineHandover(signer, id);
          setBusy(null);
          if (!r.ok) Alert.alert('Nicht möglich', r.message);
          await load();
        },
      },
    ]);
  };

  const content = () => {
    if (error) return <Text style={[styles.body, { color: colors.error }]}>{error}</Text>;
    if (!view) return <DetailSkeleton />;
    const h = view.handover;
    const pending = h.status === 'pending';
    const isSuccessor = view.role === 'successor';
    return (
      <View style={styles.section}>
        {view.org?.avatar_url
          ? <Image source={{ uri: view.org.avatar_url }} style={styles.orgLogo} contentFit="cover" />
          : <Image source={ILLUSTRATION} style={styles.illustration} contentFit="contain" />}
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {isSuccessor ? `${fromName} möchte dir ${orgName} übergeben` : `Übergabe an ${view.to.username ?? 'eine Person'}`}
        </Text>
        {h.message ? (
          <View style={[styles.quote, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.body, { color: colors.textPrimary }]}>„{h.message}“</Text>
            <Text style={[styles.meta, { color: colors.textSecondary }]}>{fromName}</Text>
          </View>
        ) : null}

        {pending ? (
          <>
            <View style={[styles.notes, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={[styles.notesTitle, { color: colors.textPrimary }]}>{isSuccessor ? 'Wenn du annimmst' : 'Wenn angenommen wird'}</Text>
              <Text style={[styles.meta, { color: colors.textSecondary }]}>
                • {isSuccessor ? 'Du wirst' : `${view.to.username ?? 'Die Person'} wird`} Inhaber: Team, Profil, Kasse, Mitglieder und Aktionen.{'\n'}
                • {fromName}: {FROM_AFTER_LABEL[h.from_after].title.toLowerCase()}.{'\n'}
                • Das Stripe-Konto für Zahlungen und die Kontakt-E-Mail laufen noch auf {fromName}. Klärt den Zugang am besten gleich zusammen.
              </Text>
            </View>
            <Text style={[styles.meta, { color: colors.textSecondary, textAlign: 'center' }]}>Anfrage {daysLeft(h.expires_at)}</Text>
          </>
        ) : (
          <Text style={[styles.body, { color: colors.textSecondary, textAlign: 'center' }]}>{STATUS_TEXT[h.status]}</Text>
        )}

        {pending && isSuccessor ? (
          <>
            <Pressable onPress={accept} disabled={!!busy} style={[styles.cta, { backgroundColor: colors.primary }]} accessibilityRole="button">
              {busy === 'accept' ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={[styles.ctaText, { color: colors.onPrimary }]}>Übernehmen</Text>}
            </Pressable>
            <Pressable onPress={decline} disabled={!!busy} style={styles.textBtn} accessibilityRole="button">
              {busy === 'decline' ? <ActivityIndicator color={colors.primary} /> : (
                <Text style={[styles.textBtnLabel, { color: colors.textSecondary }]}>Ablehnen</Text>
              )}
            </Pressable>
          </>
        ) : null}
        {h.status === 'accepted' && view.org ? (
          <HandoverSafeStep orgUuid={view.org.id} from={view.from} to={view.to} fromAfter={h.from_after} />
        ) : null}
        {h.status === 'accepted' && isSuccessor ? (
          <Pressable onPress={() => router.replace('/org/manage' as any)} style={[styles.cta, { backgroundColor: colors.primary }]} accessibilityRole="button">
            <Text style={[styles.ctaText, { color: colors.onPrimary }]}>Zum Team</Text>
          </Pressable>
        ) : null}
        {!isSuccessor && pending && view.org ? (
          <Pressable onPress={() => router.replace(`/org/handover?org=${view.org!.id}` as any)} style={styles.textBtn} accessibilityRole="button">
            <Text style={[styles.textBtnLabel, { color: colors.primary }]}>Anfrage verwalten</Text>
          </Pressable>
        ) : null}
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} style={styles.back} accessibilityRole="button" accessibilityLabel="Zurück">
          <ChevronLeftIcon width={24} height={24} color={colors.textPrimary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Übergabe</Text>
        <View style={styles.back} />
      </View>
      <ScrollView contentContainerStyle={styles.list}>{content()}</ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  back: { width: 40 },
  headerTitle: { fontSize: 18, fontFamily: 'MonaSansSemiCondensed-Bold' },
  list: { padding: 20, paddingBottom: 48 },
  loader: { marginTop: 40 },
  section: { gap: 14 },
  illustration: { width: 160, height: 160, alignSelf: 'center' },
  orgLogo: { width: 88, height: 88, borderRadius: 22, alignSelf: 'center', marginTop: 8 },
  title: { fontSize: 22, lineHeight: 28, textAlign: 'center', fontFamily: 'MonaSansSemiCondensed-Bold' },
  body: { fontSize: 15, lineHeight: 21, fontFamily: 'MonaSans-Regular' },
  meta: { fontSize: 13, lineHeight: 19, fontFamily: 'MonaSans-Regular' },
  quote: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 6 },
  notes: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 6 },
  notesTitle: { fontSize: 14, fontFamily: 'MonaSans-SemiBold' },
  cta: { borderRadius: 999, paddingVertical: 14, alignItems: 'center', marginTop: 8 },
  ctaText: { color: '#fff', fontSize: 16, fontFamily: 'MonaSans-SemiBold' },
  textBtn: { paddingVertical: 10, alignItems: 'center' },
  textBtnLabel: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
});
