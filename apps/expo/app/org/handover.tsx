// Owner: hand the organisation to a successor ("Inhaberschaft übergeben"). Pick someone from the
// team or the members (or search anyone on Ortis), choose how you stay on, add a note, send. The
// successor has to accept within 14 days; until then nothing changes and the request can be withdrawn.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { FormInput, ListSkeleton } from '@/components/org/OrgUI';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useActiveAccount } from 'thirdweb/react';
import { useTheme } from '@/context/ThemeContext';
import { useAccount } from '@/context/AccountContext';
import { searchUsersForInvite } from '@/lib/supabase-member-management';
import {
  cancelHandover, daysLeft, handoverStatus, startHandover, FROM_AFTER_LABEL, ROLE_LABEL,
  type Candidate, type FromAfter, type HandoverPerson, type OpenHandover,
} from '@/lib/org-handover';
import ChevronLeftIcon from '@/assets/icons/chevron-left.svg';

const FROM_AFTER_ORDER: FromAfter[] = ['admin', 'member', 'leave'];
type Pick = HandoverPerson & { role?: Candidate['role'] };

export default function OrgHandoverScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { org } = useLocalSearchParams<{ org?: string }>();
  const { activeAccount } = useAccount();
  const signer = useActiveAccount();
  const orgId = org || (activeAccount?.account_type === 'organisation' ? activeAccount.id : undefined);
  const orgName = activeAccount?.id === orgId ? activeAccount?.name : undefined;

  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [open, setOpen] = useState<OpenHandover | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [picked, setPicked] = useState<Pick | null>(null);
  const [fromAfter, setFromAfter] = useState<FromAfter>('admin');
  const [message, setMessage] = useState('');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<Pick[]>([]);
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    if (!signer || !orgId) return;
    const r = await handoverStatus(signer, orgId);
    setLoaded(true);
    if (!r.ok) { setError(r.message); return; }
    setError(null);
    setEnabled(r.data.enabled);
    setCandidates(r.data.candidates);
    setOpen(r.data.handover);
  }, [signer, orgId]);

  useEffect(() => { void load(); }, [load]);
  const refresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  // Anyone on Ortis, by name, when the successor is not on the team yet.
  useEffect(() => {
    if (query.trim().length < 2) { setHits([]); return; }
    const own = signer?.address ? [signer.address] : [];
    const t = setTimeout(() => {
      void searchUsersForInvite(query.trim(), own).then((users) => setHits(users.slice(0, 6).map((u) => ({
        wallet_address: u.wallet_address.toLowerCase(), username: u.username, avatar_url: u.profile_picture_url ?? null,
      }))));
    }, 250);
    return () => clearTimeout(t);
  }, [query, signer?.address]);

  const send = () => {
    if (!signer || !orgId || !picked) return;
    Alert.alert(
      `${picked.username ?? 'Diese Person'} fragen?`,
      `${picked.username ?? 'Die Person'} bekommt eine Nachricht und kann 14 Tage lang annehmen. Bis dahin bleibt alles, wie es ist.`,
      [
        { text: 'Abbrechen', style: 'cancel' },
        {
          text: 'Anfrage senden', onPress: async () => {
            setSending(true);
            const r = await startHandover(signer, orgId, picked.wallet_address, fromAfter, message);
            setSending(false);
            if (!r.ok) { Alert.alert('Nicht gesendet', r.message); return; }
            setPicked(null); setMessage(''); setQuery('');
            await load();
          },
        },
      ],
    );
  };

  const withdraw = () => {
    if (!signer || !orgId || !open) return;
    Alert.alert('Anfrage zurückziehen?', `${open.to.username ?? 'Die Person'} kann dann nicht mehr annehmen.`, [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Zurückziehen', style: 'destructive', onPress: async () => {
          const r = await cancelHandover(signer, orgId);
          if (!r.ok) Alert.alert('Nicht möglich', r.message);
          await load();
        },
      },
    ]);
  };

  const avatar = (p: HandoverPerson) => (p.avatar_url
    ? <Image source={{ uri: p.avatar_url }} style={styles.avatar} contentFit="cover" />
    : (
      <View style={[styles.avatar, styles.avatarEmpty, { backgroundColor: colors.border }]}>
        <Text style={[styles.avatarText, { color: colors.textPrimary }]}>{(p.username ?? '?').slice(0, 1).toUpperCase()}</Text>
      </View>
    ));

  const personRow = (p: Pick, sub: string | null) => {
    const active = picked?.wallet_address === p.wallet_address;
    return (
      <Pressable
        key={p.wallet_address}
        onPress={() => setPicked(active ? null : p)}
        style={[styles.person, { borderColor: active ? colors.primary : colors.border, backgroundColor: colors.surface }]}
        accessibilityRole="radio"
        accessibilityState={{ checked: active }}
        accessibilityLabel={p.username ?? 'Person'}
      >
        {avatar(p)}
        <View style={styles.personText}>
          <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={1}>{p.username}</Text>
          {sub ? <Text style={[styles.meta, { color: colors.textSecondary }]}>{sub}</Text> : null}
        </View>
        <View style={[styles.radio, { borderColor: active ? colors.primary : colors.border }]}>
          {active ? <View style={[styles.radioDot, { backgroundColor: colors.primary }]} /> : null}
        </View>
      </Pressable>
    );
  };

  const notes = (
    <View style={[styles.notes, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text style={[styles.notesTitle, { color: colors.textPrimary }]}>Gut zu wissen</Text>
      <Text style={[styles.meta, { color: colors.textSecondary }]}>
        • Die neue Person wird Inhaber in Ortis: Team, Profil, Kasse, Mitglieder und Aktionen.{'\n'}
        • Euer Stripe-Konto für Zahlungen und die Kontakt-E-Mail laufen weiter auf dich. Gib der neuen Person dort selbst Zugang oder ändere die Angaben.{'\n'}
        • Ist eure Organisation onchain eingetragen, bestätigst du die Übergabe nach der Annahme noch einmal. Du bekommst dazu eine Nachricht.
      </Text>
    </View>
  );

  const content = () => {
    if (!orgId) return <Text style={[styles.noOrg, { color: colors.textSecondary }]}>Wechsle zuerst zu deiner Organisation (Profil → Account wechseln).</Text>;
    if (error) return <Text style={[styles.body, { color: colors.error }]}>{error}</Text>;
    if (!loaded) return <ListSkeleton rows={3} />;

    if (open) {
      return (
        <View style={styles.section}>
          <View style={[styles.openCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {avatar(open.to)}
            <View style={styles.personText}>
              <Text style={[styles.name, { color: colors.textPrimary }]}>Anfrage an {open.to.username ?? 'eine Person'}</Text>
              <Text style={[styles.meta, { color: colors.textSecondary }]}>
                Wartet auf Antwort · {daysLeft(open.expires_at)} · danach: {FROM_AFTER_LABEL[open.from_after].title}
              </Text>
            </View>
          </View>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            Bis {open.to.username ?? 'die Person'} annimmt, bleibst du Inhaber. Du bekommst eine Nachricht, sobald geantwortet wurde.
          </Text>
          <Pressable onPress={withdraw} style={[styles.secondaryBtn, { borderColor: colors.border }]} accessibilityRole="button">
            <Text style={[styles.secondaryText, { color: colors.textPrimary }]}>Anfrage zurückziehen</Text>
          </Pressable>
          {notes}
        </View>
      );
    }

    if (!enabled) {
      return <Text style={[styles.body, { color: colors.textSecondary }]}>Die Übergabe ist für dich noch nicht freigeschaltet.</Text>;
    }

    const shownHits = hits.filter((h) => !candidates.some((c) => c.wallet_address === h.wallet_address));
    return (
      <View style={styles.section}>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          Du möchtest kürzertreten? Frag jemanden, ob sie oder er {orgName ?? 'die Organisation'} übernimmt. Erst wenn die Person annimmt, wechselt die Inhaberschaft.
        </Text>

        <Text style={[styles.label, { color: colors.textPrimary }]}>Wer übernimmt?</Text>
        {candidates.map((c) => personRow(c, ROLE_LABEL[c.role]))}
        {picked && !candidates.some((c) => c.wallet_address === picked.wallet_address) ? personRow(picked, 'Noch nicht im Team') : null}
        <FormInput
          value={query}
          onChangeText={setQuery}
          placeholder="Andere Person suchen"
          placeholderTextColor={colors.textSecondary}
          autoCapitalize="none"
          style={[styles.input, { borderColor: colors.border, color: colors.textPrimary }]}
        />
        {shownHits.map((h) => personRow(h, null))}

        <Text style={[styles.label, { color: colors.textPrimary }]}>Und du?</Text>
        {FROM_AFTER_ORDER.map((key) => {
          const active = fromAfter === key;
          return (
            <Pressable
              key={key}
              onPress={() => setFromAfter(key)}
              style={[styles.option, { borderColor: active ? colors.primary : colors.border, backgroundColor: colors.surface }]}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
            >
              <View style={styles.personText}>
                <Text style={[styles.name, { color: colors.textPrimary }]}>{FROM_AFTER_LABEL[key].title}</Text>
                <Text style={[styles.meta, { color: colors.textSecondary }]}>{FROM_AFTER_LABEL[key].text}</Text>
              </View>
              <View style={[styles.radio, { borderColor: active ? colors.primary : colors.border }]}>
                {active ? <View style={[styles.radioDot, { backgroundColor: colors.primary }]} /> : null}
              </View>
            </Pressable>
          );
        })}

        <Text style={[styles.label, { color: colors.textPrimary }]}>Persönliche Nachricht (optional)</Text>
        <FormInput
          value={message}
          onChangeText={setMessage}
          placeholder="Z. B. was gerade ansteht und wen man fragen kann"
          placeholderTextColor={colors.textSecondary}
          multiline
          maxLength={500}
          style={[styles.input, styles.multiline, { borderColor: colors.border, color: colors.textPrimary }]}
        />

        {notes}

        <Pressable
          onPress={send}
          disabled={!picked || sending}
          style={[styles.cta, { backgroundColor: colors.primary, opacity: !picked || sending ? 0.5 : 1 }]}
          accessibilityRole="button"
        >
          {sending ? <ActivityIndicator color={colors.onPrimary} /> : (
            <Text style={[styles.ctaText, { color: colors.onPrimary }]}>{picked ? `${picked.username} fragen` : 'Person auswählen'}</Text>
          )}
        </Pressable>
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} style={styles.back} accessibilityRole="button" accessibilityLabel="Zurück">
          <ChevronLeftIcon width={24} height={24} color={colors.textPrimary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Inhaberschaft übergeben</Text>
        <View style={styles.back} />
      </View>
      <ScrollView
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
      >
        {content()}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  noOrg: { fontSize: 15, lineHeight: 21, textAlign: 'center', marginTop: 40, fontFamily: 'MonaSans-Regular' },
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  back: { width: 40 },
  headerTitle: { fontSize: 18, fontFamily: 'MonaSansSemiCondensed-Bold' },
  list: { padding: 16, paddingBottom: 48 },
  loader: { marginTop: 40 },
  section: { gap: 10 },
  body: { fontSize: 15, lineHeight: 21, fontFamily: 'MonaSans-Regular' },
  label: { fontSize: 15, fontFamily: 'MonaSans-SemiBold', marginTop: 12 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 14, padding: 10 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 14, padding: 12 },
  personText: { flex: 1 },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  avatarEmpty: { alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  name: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  meta: { fontSize: 13, lineHeight: 19, fontFamily: 'MonaSans-Regular' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, fontFamily: 'MonaSans-Regular' },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
  notes: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 6, marginTop: 12 },
  notesTitle: { fontSize: 14, fontFamily: 'MonaSans-SemiBold' },
  openCard: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 14, padding: 12 },
  secondaryBtn: { borderWidth: 1, borderRadius: 999, paddingVertical: 12, alignItems: 'center' },
  secondaryText: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  cta: { borderRadius: 999, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
  ctaText: { color: '#fff', fontSize: 16, fontFamily: 'MonaSans-SemiBold' },
});
