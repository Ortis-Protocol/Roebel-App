// Kasse: the group fund of the active organisation (owners/admins). Income, expenses and balance
// per year; income by source as a bar chart; every booking (ticket and shop sales automatically,
// cash and expenses entered by hand); CSV export for the treasurer.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { CardSkeleton, FormInput, ListSkeleton } from '@/components/org/OrgUI';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useActiveAccount } from 'thirdweb/react';
import * as FileSystem from 'expo-file-system/legacy';
import { useTheme } from '@/context/ThemeContext';
import { useAccount } from '@/context/AccountContext';
import BottomDrawer from '@/components/BottomDrawer';
import {
  addFundEntry, fetchFund, formatEuro, fundCsv, parseEuroInput, removeFundEntry, SOURCE_LABEL,
  type FundEntry, type FundKind, type FundOverview, type FundSource,
} from '@/lib/org-fund';
import ChevronLeftIcon from '@/assets/icons/chevron-left.svg';

const EMPTY_ILLUSTRATION = require('@/assets/illustration/fund-empty.webp');
// Same palette as the illustrations: navy, gold, lavender.
const SOURCE_COLOR: Record<FundSource, string> = { tickets: '#00498B', shop: '#E8A93A', dues: '#2E9C8F', campaigns: '#E07A5F', manual: '#9C9CF0' };
const CHART_HEIGHT = 140;

const todayGerman = () => new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
/** "21.12.2026" → "2026-12-21", or null. */
function germanToIso(text: string): string | null {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
}
const formatDay = (iso: string) => iso.split('-').reverse().join('.');

export default function OrgFundScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { activeAccount } = useAccount();
  const signer = useActiveAccount();
  const orgId = activeAccount?.account_type === 'organisation' ? activeAccount.id : undefined;

  const [data, setData] = useState<FundOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [year, setYear] = useState<number | undefined>(undefined);
  const [refreshing, setRefreshing] = useState(false);
  const [sheetKind, setSheetKind] = useState<FundKind | null>(null);
  const [form, setForm] = useState({ amount: '', category: '', title: '', date: todayGerman(), note: '' });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (y?: number) => {
    if (!signer || !orgId) return;
    const r = await fetchFund(signer, orgId, y);
    if (!r.ok) { setError(r.message); return; }
    setError(null);
    setData(r.data);
  }, [signer, orgId]);

  useEffect(() => { void load(year); }, [load, year]);

  const openSheet = (kind: FundKind) => {
    setForm({ amount: '', category: '', title: '', date: todayGerman(), note: '' });
    setSheetKind(kind);
  };

  const save = async () => {
    if (!signer || !orgId || !sheetKind) return;
    const amount = parseEuroInput(form.amount);
    const date = germanToIso(form.date);
    if (!amount) { Alert.alert('Betrag fehlt', 'Bitte einen Betrag eingeben, z. B. 12,50.'); return; }
    if (!form.category) { Alert.alert('Kategorie fehlt', 'Bitte eine Kategorie wählen.'); return; }
    if (!form.title.trim()) { Alert.alert('Beschreibung fehlt', 'Wofür war das?'); return; }
    if (!date) { Alert.alert('Datum prüfen', 'Bitte das Datum so eingeben: 21.12.2026'); return; }
    setSaving(true);
    const r = await addFundEntry(signer, orgId, {
      kind: sheetKind, amount_cents: amount, category: form.category, title: form.title.trim(),
      occurred_on: date, note: form.note.trim() || null,
    });
    setSaving(false);
    if (!r.ok) { Alert.alert('Nicht gespeichert', r.message); return; }
    setSheetKind(null);
    const entryYear = Number(date.slice(0, 4));
    if (entryYear !== data?.year) setYear(entryYear);
    else await load(year);
  };

  const confirmRemove = (e: FundEntry) => {
    if (!e.editable || !signer || !orgId) return;
    Alert.alert('Eintrag entfernen?', `${e.title} · ${formatEuro(e.amount_cents)}\nDer Eintrag bleibt für die Kassenprüfung gespeichert, zählt aber nicht mehr mit.`, [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Entfernen', style: 'destructive',
        onPress: async () => {
          const r = await removeFundEntry(signer, orgId, e.id);
          if (!r.ok) Alert.alert('Nicht möglich', r.message);
          await load(year);
        },
      },
    ]);
  };

  const exportCsv = async () => {
    if (!data) return;
    const csv = fundCsv(data.entries);
    const name = `kasse-${(activeAccount?.name ?? 'organisation').toLowerCase().replace(/[^a-z0-9äöüß]+/g, '-')}-${data.year}.csv`;
    try {
      const file = `${FileSystem.cacheDirectory}${name}`;
      await FileSystem.writeAsStringAsync(file, csv);
      // Lazy: expo-sharing is native and missing in older store binaries.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Sharing = require('expo-sharing') as { shareAsync(uri: string, o?: { mimeType?: string; dialogTitle?: string; UTI?: string }): Promise<void> };
      await Sharing.shareAsync(file, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle: 'Kasse exportieren' });
    } catch {
      // No sharing module (old binary) or the sheet failed: share the text itself.
      await Share.share({ message: csv, title: name }).catch(() => undefined);
    }
  };

  const chart = (d: FundOverview) => {
    const max = Math.max(1, ...d.summary.by_source.map((s) => s.income_cents));
    return (
      <View style={[styles.card, { borderColor: colors.border }]}>
        <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Einnahmen nach Herkunft</Text>
        <View style={styles.chart}>
          {d.summary.by_source.map((s) => (
            <View key={s.source} style={styles.barCol}>
              <Text style={[styles.barValue, { color: colors.textPrimary }]}>{formatEuro(s.income_cents)}</Text>
              <View style={[styles.barTrack, { height: CHART_HEIGHT }]}>
                <View style={[styles.bar, { height: Math.max(3, (s.income_cents / max) * CHART_HEIGHT), backgroundColor: SOURCE_COLOR[s.source] }]} />
              </View>
              <Text style={[styles.barLabel, { color: colors.textSecondary }]}>{SOURCE_LABEL[s.source]}</Text>
            </View>
          ))}
        </View>
        <Text style={[styles.hint, { color: colors.textTertiary }]}>Tickets und Shop nach der Ortis-Gebühr, vor den Stripe-Gebühren.</Text>
      </View>
    );
  };

  const entryRow = (e: FundEntry) => (
    <Pressable
      key={e.id}
      onLongPress={() => confirmRemove(e)}
      delayLongPress={350}
      accessibilityRole={e.editable ? 'button' : 'text'}
      accessibilityHint={e.editable ? 'Lange drücken zum Entfernen' : undefined}
      style={[styles.entry, { borderBottomColor: colors.border }]}
    >
      <View style={[styles.dot, { backgroundColor: e.kind === 'expense' ? colors.textTertiary : SOURCE_COLOR[e.source] }]} />
      <View style={styles.entryText}>
        <Text style={[styles.entryTitle, { color: colors.textPrimary }]} numberOfLines={1}>{e.title}</Text>
        <Text style={[styles.entryMeta, { color: colors.textSecondary }]} numberOfLines={1}>
          {formatDay(e.date)} · {e.category}{e.fee_cents ? ` · Gebühr ${formatEuro(e.fee_cents)}` : ''}
        </Text>
        {e.note ? <Text style={[styles.entryMeta, { color: colors.textTertiary }]} numberOfLines={2}>{e.note}</Text> : null}
      </View>
      <Text style={[styles.entryAmount, { color: e.kind === 'income' ? colors.success : colors.textPrimary }]}>
        {e.kind === 'income' ? '+' : '−'}{formatEuro(e.amount_cents)}
      </Text>
    </Pressable>
  );

  const body = () => {
    if (!orgId) return <Text style={[styles.empty, { color: colors.textSecondary }]}>Wechsle zuerst zu deiner Organisation (Profil → Account wechseln).</Text>;
    if (error) return <Text style={[styles.empty, { color: colors.error }]}>{error}</Text>;
    if (!data) return <><CardSkeleton cards={1} height={150} /><ListSkeleton rows={5} /></>;
    const s = data.summary;
    return (
      <>
        {data.years.length > 1 ? (
          <View style={styles.years}>
            {data.years.map((y) => (
              <Pressable key={y} onPress={() => setYear(y)} accessibilityRole="tab" accessibilityState={{ selected: y === data.year }}
                style={[styles.yearChip, { backgroundColor: y === data.year ? colors.textPrimary : colors.surface }]}>
                <Text style={[styles.yearText, { color: y === data.year ? colors.background : colors.textPrimary }]}>{y}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        <View style={styles.balance}>
          <Text style={[styles.balanceLabel, { color: colors.textSecondary }]}>Kassenstand {data.year}</Text>
          <Text style={[styles.balanceValue, { color: s.balance_cents < 0 ? colors.error : colors.textPrimary }]}>{formatEuro(s.balance_cents)}</Text>
          <View style={styles.balanceRow}>
            <Text style={[styles.balanceSub, { color: colors.textSecondary }]}>Einnahmen <Text style={{ color: colors.success }}>{formatEuro(s.income_cents)}</Text></Text>
            <Text style={[styles.balanceSub, { color: colors.textSecondary }]}>Ausgaben <Text style={{ color: colors.textPrimary }}>{formatEuro(s.expense_cents)}</Text></Text>
          </View>
        </View>

        <View style={styles.actions}>
          <Pressable onPress={() => openSheet('income')} accessibilityRole="button" style={[styles.primaryBtn, { backgroundColor: colors.primary }]}>
            <Text style={[styles.primaryText, { color: colors.onPrimary }]}>+ Einnahme erfassen</Text>
          </Pressable>
          <Pressable onPress={() => openSheet('expense')} accessibilityRole="button" style={[styles.secondaryBtn, { borderColor: colors.border }]}>
            <Text style={[styles.secondaryText, { color: colors.textPrimary }]}>+ Ausgabe erfassen</Text>
          </Pressable>
        </View>

        {s.income_cents > 0 ? chart(data) : null}

        <View style={styles.listHead}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Alle Buchungen</Text>
          {data.entries.length ? (
            <Pressable onPress={() => void exportCsv()} accessibilityRole="button" hitSlop={8}>
              <Text style={[styles.exportText, { color: colors.primary }]}>Exportieren</Text>
            </Pressable>
          ) : null}
        </View>
        {data.entries.length ? (
          <>
            {data.entries.map(entryRow)}
            <Text style={[styles.hint, { color: colors.textTertiary }]}>Selbst erfasste Einträge: lange drücken zum Entfernen.</Text>
          </>
        ) : (
          <View style={styles.emptyState}>
            <Image source={EMPTY_ILLUSTRATION} style={styles.emptyImage} contentFit="contain" />
            <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>Noch keine Buchungen in {data.year}</Text>
            <Text style={[styles.empty, { color: colors.textSecondary }]}>
              Ticket- und Shop-Verkäufe erscheinen hier von selbst. Bargeld, Fördermittel und Ausgaben tragt ihr oben ein.
            </Text>
          </View>
        )}
      </>
    );
  };

  const categories = sheetKind && data ? data.categories[sheetKind] : [];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} hitSlop={8} accessibilityRole="button" accessibilityLabel="Zurück" style={styles.side}>
          <ChevronLeftIcon width={24} height={24} color={colors.textPrimary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Kasse</Text>
        <View style={styles.side} />
      </View>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(year); setRefreshing(false); }} tintColor={colors.primary} />}
      >
        {body()}
      </ScrollView>

      <BottomDrawer visible={sheetKind !== null} onClose={() => setSheetKind(null)} keyboardAware>
        <View style={styles.sheet}>
          <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>{sheetKind === 'expense' ? 'Ausgabe erfassen' : 'Einnahme erfassen'}</Text>
          <FormInput
            value={form.amount}
            onChangeText={(t) => setForm({ ...form, amount: t })}
            placeholder="0,00 €"
            placeholderTextColor={colors.textTertiary}
            keyboardType="decimal-pad"
            style={[styles.amountInput, { color: colors.textPrimary, borderColor: colors.border }]}
          />
          <View style={styles.chips}>
            {categories.map((c) => (
              <Pressable key={c} onPress={() => setForm({ ...form, category: c })} accessibilityRole="radio" accessibilityState={{ selected: form.category === c }}
                style={[styles.chip, { backgroundColor: form.category === c ? colors.textPrimary : colors.surface }]}>
                <Text style={[styles.chipText, { color: form.category === c ? colors.background : colors.textPrimary }]}>{c}</Text>
              </Pressable>
            ))}
          </View>
          <FormInput
            value={form.title}
            onChangeText={(t) => setForm({ ...form, title: t })}
            placeholder={sheetKind === 'expense' ? 'Wofür? z. B. Neue Boxhandschuhe' : 'Woher? z. B. Kuchenverkauf Sommerfest'}
            placeholderTextColor={colors.textTertiary}
            maxLength={120}
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
          />
          <FormInput
            value={form.date}
            onChangeText={(t) => setForm({ ...form, date: t })}
            placeholder="TT.MM.JJJJ"
            placeholderTextColor={colors.textTertiary}
            keyboardType="numbers-and-punctuation"
            maxLength={10}
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
          />
          <FormInput
            value={form.note}
            onChangeText={(t) => setForm({ ...form, note: t })}
            placeholder="Notiz (optional), z. B. Beleg-Nr. 17"
            placeholderTextColor={colors.textTertiary}
            maxLength={500}
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
          />
          <Pressable onPress={() => void save()} disabled={saving} accessibilityRole="button"
            style={[styles.saveBtn, { backgroundColor: colors.primary, opacity: saving ? 0.6 : 1 }]}>
            {saving ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={[styles.primaryText, { color: colors.onPrimary }]}>Speichern</Text>}
          </Pressable>
        </View>
      </BottomDrawer>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  side: { width: 40 },
  headerTitle: { fontSize: 18, fontFamily: 'MonaSansSemiCondensed-Bold' },
  content: { paddingHorizontal: 16, paddingBottom: 48 },
  loader: { marginTop: 48 },
  years: { flexDirection: 'row', gap: 8, paddingTop: 12 },
  yearChip: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  yearText: { fontSize: 14, fontFamily: 'MonaSans-SemiBold' },
  balance: { paddingTop: 20, paddingBottom: 16, gap: 4 },
  balanceLabel: { fontSize: 14, fontFamily: 'MonaSans-Medium' },
  balanceValue: { fontSize: 36, lineHeight: 42, fontFamily: 'MonaSansSemiCondensed-Bold' },
  balanceRow: { flexDirection: 'row', gap: 20 },
  balanceSub: { fontSize: 14, fontFamily: 'MonaSans-Regular' },
  actions: { flexDirection: 'row', gap: 8, marginBottom: 20 },
  primaryBtn: { flex: 1, borderRadius: 999, paddingVertical: 12, alignItems: 'center' },
  primaryText: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  secondaryBtn: { flex: 1, borderRadius: 999, paddingVertical: 12, alignItems: 'center', borderWidth: 1 },
  secondaryText: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  card: { borderWidth: 1, borderRadius: 20, padding: 16, marginBottom: 24 },
  cardTitle: { fontSize: 16, fontFamily: 'MonaSans-SemiBold', marginBottom: 12 },
  chart: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'flex-end' },
  barCol: { alignItems: 'center', width: 96, gap: 6 },
  barValue: { fontSize: 12, fontFamily: 'MonaSans-SemiBold' },
  barTrack: { justifyContent: 'flex-end' },
  bar: { width: 44, borderTopLeftRadius: 8, borderTopRightRadius: 8 },
  barLabel: { fontSize: 12, fontFamily: 'MonaSans-Medium' },
  hint: { fontSize: 12, lineHeight: 17, marginTop: 10, fontFamily: 'MonaSans-Regular' },
  listHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  sectionTitle: { fontSize: 20, fontFamily: 'MonaSansSemiCondensed-Bold' },
  exportText: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  dot: { width: 10, height: 10, borderRadius: 5 },
  entryText: { flex: 1, gap: 2 },
  entryTitle: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  entryMeta: { fontSize: 13, fontFamily: 'MonaSans-Regular' },
  entryAmount: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  emptyState: { alignItems: 'center', paddingTop: 16, paddingHorizontal: 12 },
  emptyImage: { width: 180, height: 180, marginBottom: 12 },
  emptyTitle: { fontSize: 18, marginBottom: 6, textAlign: 'center', fontFamily: 'MonaSansSemiCondensed-Bold' },
  empty: { fontSize: 15, lineHeight: 21, textAlign: 'center', fontFamily: 'MonaSans-Regular' },
  sheet: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 24, gap: 12 },
  sheetTitle: { fontSize: 20, fontFamily: 'MonaSansSemiCondensed-Bold' },
  amountInput: { fontSize: 32, borderBottomWidth: 1, paddingVertical: 6, fontFamily: 'MonaSansSemiCondensed-Bold' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  chipText: { fontSize: 13, fontFamily: 'MonaSans-Medium' },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, fontFamily: 'MonaSans-Regular' },
  saveBtn: { borderRadius: 999, paddingVertical: 14, alignItems: 'center', marginTop: 4 },
});
