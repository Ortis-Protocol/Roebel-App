// Org owners/admins: Unterstützen-Aktionen. Create one (title, story, goal, optional end date), see the
// progress, share the public link, end it. Opened from /org/manage (?org=<id>) or the active org.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useActiveAccount } from 'thirdweb/react';
import { useTheme } from '@/context/ThemeContext';
import { useAccount } from '@/context/AccountContext';
import BottomDrawer from '@/components/BottomDrawer';
import { CampaignProgress } from '@/components/org/CampaignCard';
import {
  campaignWebUrl, closeCampaign, listOrgCampaigns, saveCampaign, type Campaign,
} from '@/lib/org-campaigns';
import { parseEuroInput } from '@/lib/org-fund';
import ChevronLeftIcon from '@/assets/icons/chevron-left.svg';

const ILLUSTRATION = require('@/assets/illustration/campaign.webp');
type Form = { id?: string; title: string; description: string; goal: string; endsOn: string };
const EMPTY_FORM: Form = { title: '', description: '', goal: '', endsOn: '' };

function germanToIso(text: string): string | null {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
}
const isoToGerman = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '');

export default function OrgCampaignsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { org } = useLocalSearchParams<{ org?: string }>();
  const { activeAccount } = useAccount();
  const signer = useActiveAccount();
  const orgId = org || (activeAccount?.account_type === 'organisation' ? activeAccount.id : undefined);

  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [paymentsReady, setPaymentsReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!signer || !orgId) return;
    const r = await listOrgCampaigns(signer, orgId);
    if (!r.ok) { setError(r.message); return; }
    setError(null);
    setCampaigns(r.data.campaigns);
    setEnabled(r.data.enabled);
    setPaymentsReady(r.data.payments_ready);
  }, [signer, orgId]);

  useEffect(() => { void load(); }, [load]);
  const refresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const save = async () => {
    if (!signer || !orgId || !form) return;
    const goal = parseEuroInput(form.goal);
    if (!goal) { Alert.alert('Ziel fehlt', 'Wie viel wollt ihr sammeln? Zum Beispiel 800.'); return; }
    const endsOn = form.endsOn.trim() ? germanToIso(form.endsOn) : null;
    if (form.endsOn.trim() && !endsOn) { Alert.alert('Enddatum', 'Bitte als TT.MM.JJJJ eingeben oder leer lassen.'); return; }
    setSaving(true);
    const r = await saveCampaign(signer, orgId, {
      id: form.id, title: form.title, description: form.description, goal_cents: goal, ends_on: endsOn,
    });
    setSaving(false);
    if (!r.ok) { Alert.alert('Nicht gespeichert', r.message); return; }
    setForm(null);
    await load();
  };

  const end = (c: Campaign) =>
    Alert.alert(`„${c.title}“ beenden?`, 'Danach kann niemand mehr unterstützen. Das Gesammelte bleibt bei euch.', [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Beenden', style: 'destructive', onPress: async () => {
          if (!signer || !orgId) return;
          const r = await closeCampaign(signer, orgId, c.id);
          if (!r.ok) Alert.alert('Nicht möglich', r.message);
          await load();
        },
      },
    ]);

  const share = (c: Campaign) =>
    void Share.share({ message: `${c.title} – ${c.org_name}. Hilf mit: ${campaignWebUrl(c.id)}` });

  const canCreate = enabled && paymentsReady;
  const openCount = campaigns?.filter((c) => c.open).length ?? 0;

  const content = () => {
    if (error) return <Text style={[styles.empty, { color: colors.error }]}>{error}</Text>;
    if (!campaigns) return <ActivityIndicator style={styles.loader} color={colors.primary} />;
    if (!campaigns.length) {
      return (
        <View style={styles.emptyState}>
          <Image source={ILLUSTRATION} style={styles.emptyImage} contentFit="contain" />
          <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>Sammelt gemeinsam für ein Ziel</Text>
          <Text style={[styles.empty, { color: colors.textSecondary }]}>
            {!enabled
              ? 'Aktionen sind für eure Organisation noch nicht freigeschaltet.'
              : !paymentsReady
                ? 'Richtet zuerst Zahlungen ein (Einstellungen → Zahlungen). Dann könnt ihr eine Aktion starten.'
                : 'Neue Trikots, ein Zelt fürs Sommerfest, die Fahrt zum Turnier: startet eine Aktion und teilt den Link. Unterstützen geht auch ohne App.'}
          </Text>
        </View>
      );
    }
    return campaigns.map((c) => (
      <View key={c.id} style={[styles.card, { backgroundColor: colors.surface }]}>
        <View style={styles.cardHead}>
          <Text style={[styles.cardTitle, { color: colors.textPrimary }]} numberOfLines={2}>{c.title}</Text>
          <Text style={[styles.badge, { color: c.open ? colors.primary : colors.textTertiary }]}>{c.open ? 'Läuft' : 'Beendet'}</Text>
        </View>
        <CampaignProgress campaign={c} />
        <View style={styles.cardActions}>
          <Pressable onPress={() => router.push({ pathname: '/aktion/[id]', params: { id: c.id } } as never)} accessibilityRole="button">
            <Text style={[styles.action, { color: colors.textPrimary }]}>Ansehen</Text>
          </Pressable>
          {c.open ? (
            <>
              <Pressable onPress={() => share(c)} accessibilityRole="button">
                <Text style={[styles.action, { color: colors.textPrimary }]}>Link teilen</Text>
              </Pressable>
              <Pressable
                onPress={() => setForm({ id: c.id, title: c.title, description: c.description, goal: String(c.goal_cents / 100).replace('.', ','), endsOn: isoToGerman(c.ends_on) })}
                accessibilityRole="button"
              >
                <Text style={[styles.action, { color: colors.textPrimary }]}>Bearbeiten</Text>
              </Pressable>
              <Pressable onPress={() => end(c)} accessibilityRole="button">
                <Text style={[styles.action, { color: colors.error }]}>Beenden</Text>
              </Pressable>
            </>
          ) : null}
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
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Aktionen</Text>
        <View style={styles.back} />
      </View>
      <ScrollView
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} />}
      >
        {content()}
        {canCreate && campaigns && openCount < 3 ? (
          <Pressable onPress={() => setForm(EMPTY_FORM)} accessibilityRole="button" style={[styles.newBtn, { backgroundColor: colors.primary }]}>
            <Text style={[styles.newText, { color: colors.onPrimary }]}>Neue Aktion starten</Text>
          </Pressable>
        ) : null}
        <Text style={[styles.hint, { color: colors.textTertiary }]}>
          Gebühr: 2 % + 0,10 € pro Unterstützung, dazu die Stripe-Gebühr. Das Geld geht direkt auf euer Konto und erscheint in eurer Kasse.
        </Text>
      </ScrollView>

      <BottomDrawer visible={form !== null} onClose={() => setForm(null)} keyboardAware>
        {form ? (
          <View style={styles.sheet}>
            <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>{form.id ? 'Aktion bearbeiten' : 'Neue Aktion'}</Text>
            <TextInput
              value={form.title}
              onChangeText={(t) => setForm({ ...form, title: t })}
              placeholder="Wofür sammelt ihr? z. B. Neue Trikots"
              placeholderTextColor={colors.textTertiary}
              maxLength={80}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
            />
            <TextInput
              value={form.description}
              onChangeText={(t) => setForm({ ...form, description: t })}
              placeholder="Erzählt kurz, warum und was mit dem Geld passiert."
              placeholderTextColor={colors.textTertiary}
              maxLength={2000}
              multiline
              style={[styles.input, styles.multiline, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
            />
            <View style={styles.row}>
              <TextInput
                value={form.goal}
                onChangeText={(t) => setForm({ ...form, goal: t })}
                placeholder="Ziel in €"
                placeholderTextColor={colors.textTertiary}
                keyboardType="decimal-pad"
                maxLength={10}
                style={[styles.input, styles.half, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
              />
              <TextInput
                value={form.endsOn}
                onChangeText={(t) => setForm({ ...form, endsOn: t })}
                placeholder="Ende TT.MM.JJJJ (optional)"
                placeholderTextColor={colors.textTertiary}
                keyboardType="numbers-and-punctuation"
                maxLength={10}
                style={[styles.input, styles.half, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
              />
            </View>
            <Pressable onPress={() => void save()} disabled={saving} accessibilityRole="button"
              style={[styles.newBtn, { backgroundColor: colors.primary, opacity: saving ? 0.6 : 1 }]}>
              {saving ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={[styles.newText, { color: colors.onPrimary }]}>{form.id ? 'Speichern' : 'Aktion starten'}</Text>}
            </Pressable>
          </View>
        ) : null}
      </BottomDrawer>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  back: { width: 40 },
  headerTitle: { fontSize: 18, fontFamily: 'MonaSansSemiCondensed-Bold' },
  list: { padding: 16, gap: 12, paddingBottom: 40 },
  loader: { marginTop: 40 },
  emptyState: { alignItems: 'center', paddingTop: 16 },
  emptyImage: { width: 180, height: 180, marginBottom: 12 },
  emptyTitle: { fontSize: 18, marginBottom: 6, fontFamily: 'MonaSansSemiCondensed-Bold' },
  empty: { fontSize: 15, lineHeight: 21, textAlign: 'center', fontFamily: 'MonaSans-Regular' },
  card: { borderRadius: 16, padding: 14, gap: 10 },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  cardTitle: { flex: 1, fontSize: 16, fontFamily: 'MonaSans-SemiBold' },
  badge: { fontSize: 13, fontFamily: 'MonaSans-SemiBold' },
  cardActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 18 },
  action: { fontSize: 14, fontFamily: 'MonaSans-Medium' },
  newBtn: { borderRadius: 999, paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  newText: { fontSize: 16, fontFamily: 'MonaSans-SemiBold' },
  hint: { fontSize: 12, lineHeight: 17, textAlign: 'center', fontFamily: 'MonaSans-Regular' },
  sheet: { padding: 20, gap: 10 },
  sheetTitle: { fontSize: 20, marginBottom: 4, fontFamily: 'MonaSansSemiCondensed-Bold' },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, fontFamily: 'MonaSans-Regular' },
  multiline: { minHeight: 110, textAlignVertical: 'top' },
  row: { flexDirection: 'row', gap: 8 },
  half: { flex: 1 },
});
