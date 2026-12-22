// Org owners/admins: the "Unterstützt von" list on the profile. Link a business that is on Ortis
// (its name and logo follow its own profile, and it shows "Wir unterstützen") or enter a name and
// website by hand. Optional perk, e.g. "10 % für Mitglieder". Sort with the arrows.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { FormInput, ListSkeleton } from '@/components/org/OrgUI';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useActiveAccount } from 'thirdweb/react';
import { useTheme } from '@/context/ThemeContext';
import { useAccount } from '@/context/AccountContext';
import BottomDrawer from '@/components/BottomDrawer';
import {
  initials, listOrgSponsors, removeSponsor, reorderSponsors, saveSponsor, searchOrgAccounts,
  type AccountHit, type Sponsor, type SponsorDraft,
} from '@/lib/org-sponsors';
import ChevronLeftIcon from '@/assets/icons/chevron-left.svg';

const EMPTY_ILLUSTRATION = require('@/assets/illustration/org-sponsors.webp');
type Form = SponsorDraft & { linkedName: string | null; linkedLogo: string | null };
const EMPTY_FORM: Form = { sponsor_account_id: null, name: '', website_url: '', perk: '', linkedName: null, linkedLogo: null };

export default function OrgSponsorsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { org } = useLocalSearchParams<{ org?: string }>();
  const { activeAccount } = useAccount();
  const signer = useActiveAccount();
  const orgId = org || (activeAccount?.account_type === 'organisation' ? activeAccount.id : undefined);

  const [sponsors, setSponsors] = useState<Sponsor[] | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [form, setForm] = useState<Form | null>(null);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<AccountHit[]>([]);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!signer || !orgId) return;
    const r = await listOrgSponsors(signer, orgId);
    if (!r.ok) { setError(r.message); return; }
    setError(null);
    setSponsors(r.data.sponsors);
    setEnabled(r.data.enabled);
  }, [signer, orgId]);

  useEffect(() => { void load(); }, [load]);
  const refresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  // Search businesses on Ortis while typing (only when nothing is linked yet).
  useEffect(() => {
    if (!form || form.sponsor_account_id) { setHits([]); return; }
    const t = setTimeout(() => { void searchOrgAccounts(query, orgId).then(setHits); }, 250);
    return () => clearTimeout(t);
  }, [query, form, orgId]);

  const openNew = () => { setQuery(''); setForm(EMPTY_FORM); };
  const openEdit = (s: Sponsor) => {
    setQuery('');
    setForm({
      id: s.id, sponsor_account_id: s.sponsor_account_id, name: s.sponsor_account_id ? '' : s.name,
      website_url: s.website_url ?? '', perk: s.perk ?? '',
      linkedName: s.sponsor_account_id ? s.name : null, linkedLogo: s.sponsor_account_id ? s.logo_url : null,
    });
  };

  const save = async () => {
    if (!signer || !orgId || !form) return;
    const name = form.sponsor_account_id ? '' : (form.name || query).trim();
    setSaving(true);
    const r = await saveSponsor(signer, orgId, { id: form.id, sponsor_account_id: form.sponsor_account_id, name, website_url: form.website_url, perk: form.perk });
    setSaving(false);
    if (!r.ok) { Alert.alert('Nicht gespeichert', r.message); return; }
    setForm(null);
    await load();
  };

  const remove = (s: Sponsor) =>
    Alert.alert(`${s.name} entfernen?`, 'Der Sponsor verschwindet von eurem Profil.', [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Entfernen', style: 'destructive', onPress: async () => {
          if (!signer || !orgId) return;
          const r = await removeSponsor(signer, orgId, s.id);
          if (!r.ok) Alert.alert('Nicht möglich', r.message);
          await load();
        },
      },
    ]);

  const move = async (index: number, dir: -1 | 1) => {
    if (!signer || !orgId || !sponsors) return;
    const next = [...sponsors];
    const j = index + dir;
    if (j < 0 || j >= next.length) return;
    [next[index], next[j]] = [next[j], next[index]];
    setSponsors(next);
    const r = await reorderSponsors(signer, orgId, next.map((s) => s.id));
    if (!r.ok) { Alert.alert('Nicht gespeichert', r.message); await load(); }
  };

  const logo = (name: string, url: string | null) => (url
    ? <Image source={{ uri: url }} style={styles.logo} contentFit="cover" />
    : (
      <View style={[styles.logo, styles.initials, { backgroundColor: colors.border }]}>
        <Text style={[styles.initialsText, { color: colors.textPrimary }]}>{initials(name)}</Text>
      </View>
    ));

  const content = () => {
    if (!orgId) return <Text style={[styles.noOrg, { color: colors.textSecondary }]}>Wechsle zuerst zu deiner Organisation (Profil → Account wechseln).</Text>;
    if (error) return <Text style={[styles.empty, { color: colors.error }]}>{error}</Text>;
    if (!sponsors) return <ListSkeleton rows={4} />;
    if (!sponsors.length) {
      return (
        <View style={styles.emptyState}>
          <Image source={EMPTY_ILLUSTRATION} style={styles.emptyImage} contentFit="contain" />
          <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>Zeigt, wer euch unterstützt</Text>
          <Text style={[styles.empty, { color: colors.textSecondary }]}>
            {enabled
              ? 'Die Bäckerei, die Trikots sponsert, oder der Getränkemarkt fürs Sommerfest: sie erscheinen unter „Unterstützt von“ auf eurem Profil.'
              : 'Sponsoren sind für eure Organisation noch nicht freigeschaltet.'}
          </Text>
        </View>
      );
    }
    return sponsors.map((s, i) => (
      <View key={s.id} style={[styles.row, { borderBottomColor: colors.border }]}>
        <Pressable onPress={() => openEdit(s)} accessibilityRole="button" accessibilityLabel={`${s.name} bearbeiten`} style={styles.rowMain}>
          {logo(s.name, s.logo_url)}
          <View style={styles.rowText}>
            <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={1}>{s.name}</Text>
            <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
              {[s.sponsor_account_id ? 'Auf Ortis' : null, s.perk].filter(Boolean).join(' · ') || 'Ohne Vorteil'}
            </Text>
          </View>
        </Pressable>
        <View style={styles.rowActions}>
          <Pressable onPress={() => void move(i, -1)} disabled={i === 0} hitSlop={6} accessibilityRole="button" accessibilityLabel="Nach oben">
            <Text style={[styles.arrow, { color: i === 0 ? colors.border : colors.textPrimary }]}>↑</Text>
          </Pressable>
          <Pressable onPress={() => void move(i, 1)} disabled={i === sponsors.length - 1} hitSlop={6} accessibilityRole="button" accessibilityLabel="Nach unten">
            <Text style={[styles.arrow, { color: i === sponsors.length - 1 ? colors.border : colors.textPrimary }]}>↓</Text>
          </Pressable>
          <Pressable onPress={() => remove(s)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`${s.name} entfernen`}>
            <Text style={[styles.arrow, { color: colors.error }]}>✕</Text>
          </Pressable>
        </View>
      </View>
    ));
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} hitSlop={8} accessibilityRole="button" accessibilityLabel="Zurück" style={styles.back}>
          <ChevronLeftIcon width={24} height={24} color={colors.textPrimary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Sponsoren</Text>
        <View style={styles.back} />
      </View>
      <ScrollView contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} />}>
        {content()}
        {enabled && sponsors ? (
          <Pressable onPress={openNew} accessibilityRole="button" style={[styles.addBtn, { backgroundColor: colors.primary }]}>
            <Text style={[styles.addText, { color: colors.onPrimary }]}>Sponsor hinzufügen</Text>
          </Pressable>
        ) : null}
      </ScrollView>

      <BottomDrawer visible={form !== null} onClose={() => setForm(null)} keyboardAware>
        {form ? (
          <View style={styles.sheet}>
            <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>{form.id ? 'Sponsor bearbeiten' : 'Sponsor hinzufügen'}</Text>
            {form.sponsor_account_id ? (
              <View style={[styles.linked, { backgroundColor: colors.surface }]}>
                {logo(form.linkedName ?? '', form.linkedLogo)}
                <View style={styles.rowText}>
                  <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={1}>{form.linkedName}</Text>
                  <Text style={[styles.meta, { color: colors.textSecondary }]}>Name und Logo kommen von seinem Ortis-Profil.</Text>
                </View>
                <Pressable onPress={() => setForm({ ...form, sponsor_account_id: null, linkedName: null, linkedLogo: null })} hitSlop={8} accessibilityRole="button" accessibilityLabel="Verknüpfung lösen">
                  <Text style={[styles.arrow, { color: colors.textSecondary }]}>✕</Text>
                </Pressable>
              </View>
            ) : (
              <>
                <FormInput
                  value={form.name || query}
                  onChangeText={(t) => { setQuery(t); setForm({ ...form, name: t }); }}
                  placeholder="Name, z. B. Bäckerei Müller"
                  placeholderTextColor={colors.textTertiary}
                  maxLength={80}
                  style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
                />
                {hits.length ? (
                  <View style={[styles.hits, { borderColor: colors.border }]}>
                    <Text style={[styles.meta, { color: colors.textTertiary }]}>Auf Ortis gefunden – antippen zum Verknüpfen:</Text>
                    {hits.slice(0, 5).map((h) => (
                      <Pressable key={h.id} accessibilityRole="button"
                        onPress={() => setForm({ ...form, sponsor_account_id: h.id, name: '', linkedName: h.name, linkedLogo: h.avatar_url })}
                        style={styles.hit}>
                        {logo(h.name, h.avatar_url)}
                        <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={1}>{h.name}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </>
            )}
            <FormInput
              value={form.website_url}
              onChangeText={(t) => setForm({ ...form, website_url: t })}
              placeholder={form.sponsor_account_id ? 'Webseite (optional, sonst vom Profil)' : 'Webseite (optional)'}
              placeholderTextColor={colors.textTertiary}
              autoCapitalize="none"
              keyboardType="url"
              maxLength={300}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
            />
            <FormInput
              value={form.perk}
              onChangeText={(t) => setForm({ ...form, perk: t })}
              placeholder="Vorteil für Mitglieder (optional), z. B. 10 % Rabatt"
              placeholderTextColor={colors.textTertiary}
              maxLength={140}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
            />
            <Pressable onPress={() => void save()} disabled={saving} accessibilityRole="button"
              style={[styles.addBtn, { backgroundColor: colors.primary, opacity: saving ? 0.6 : 1 }]}>
              {saving ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={[styles.addText, { color: colors.onPrimary }]}>Speichern</Text>}
            </Pressable>
          </View>
        ) : null}
      </BottomDrawer>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  noOrg: { fontSize: 15, lineHeight: 21, textAlign: 'center', marginTop: 40, fontFamily: 'MonaSans-Regular' },
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  back: { width: 40 },
  headerTitle: { fontSize: 18, fontFamily: 'MonaSansSemiCondensed-Bold' },
  list: { padding: 16, paddingBottom: 40 },
  loader: { marginTop: 40 },
  emptyState: { alignItems: 'center', paddingTop: 16, gap: 6 },
  emptyImage: { width: 160, height: 160 },
  emptyTitle: { fontSize: 18, fontFamily: 'MonaSansSemiCondensed-Bold' },
  empty: { fontSize: 15, lineHeight: 21, textAlign: 'center', fontFamily: 'MonaSans-Regular' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowText: { flex: 1 },
  rowActions: { flexDirection: 'row', gap: 14 },
  logo: { width: 44, height: 44, borderRadius: 11 },
  initials: { alignItems: 'center', justifyContent: 'center' },
  initialsText: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  name: { fontSize: 15, fontFamily: 'MonaSans-SemiBold', flexShrink: 1 },
  meta: { fontSize: 13, fontFamily: 'MonaSans-Regular' },
  arrow: { fontSize: 18, fontFamily: 'MonaSans-SemiBold' },
  addBtn: { borderRadius: 999, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
  addText: { fontSize: 16, fontFamily: 'MonaSans-SemiBold' },
  sheet: { padding: 20, gap: 10 },
  sheetTitle: { fontSize: 20, marginBottom: 4, fontFamily: 'MonaSansSemiCondensed-Bold' },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, fontFamily: 'MonaSans-Regular' },
  linked: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 12, padding: 10 },
  hits: { borderWidth: 1, borderRadius: 12, padding: 10, gap: 8 },
  hit: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
