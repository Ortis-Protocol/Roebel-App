// Org owners/admins: Unterstützen-Aktionen, GoFundMe-style. Cards with a progress ring; a new Aktion
// is set up step by step (Wofür → Wie viel → Geschichte → Bilder & Video → Bis wann → Prüfen), then a "bereit zum
// Teilen" screen. Editing opens the review step, where every line jumps back to its step.
// Opened from /org/manage (?org=<id>) or the active org.
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, Share,
  StyleSheet, Text, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useActiveAccount } from 'thirdweb/react';
import { useTheme } from '@/context/ThemeContext';
import { useAccount } from '@/context/AccountContext';
import { CampaignProgress } from '@/components/org/CampaignCard';
import { CardSkeleton, FormInput } from '@/components/org/OrgUI';
import { CampaignMediaEditor, isUploading, mediaFromSlots, slotsFromMedia, type MediaSlot } from '@/components/org/CampaignMedia';
import {
  campaignWebUrl, closeCampaign, euroShort, listOrgCampaigns, saveCampaign, type Campaign,
} from '@/lib/org-campaigns';
import { parseEuroInput } from '@/lib/org-fund';
import ChevronLeftIcon from '@/assets/icons/chevron-left.svg';

const ILLUSTRATION = require('@/assets/illustration/campaign.webp');
type Form = { id?: string; title: string; description: string; goal: string; endsOn: string; media: MediaSlot[] };
const EMPTY_FORM: Form = { title: '', description: '', goal: '', endsOn: '', media: [] };
const STEPS = ['title', 'goal', 'story', 'media', 'end', 'review'] as const;
const INPUT_STEPS = STEPS.length - 1;
type Step = (typeof STEPS)[number];
const TITLE_IDEAS = ['Neue Trikots', 'Ein Zelt fürs Sommerfest', 'Fahrt zum Turnier', 'Neue Ausrüstung'];
const GOAL_IDEAS = [500, 1000, 2500];
const END_IDEAS: { label: string; days: number | null }[] = [
  { label: 'Ohne Enddatum', days: null }, { label: '2 Wochen', days: 14 }, { label: '1 Monat', days: 30 }, { label: '3 Monate', days: 90 },
];

function germanToIso(text: string): string | null {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
}
const coverOf = (c: Campaign): string | null => c.media?.find((m) => m.type === 'image')?.url ?? null;

function mediaSummary(slots: MediaSlot[]): string {
  const images = slots.filter((s) => s.type === 'image').length;
  const video = slots.some((s) => s.type === 'video');
  if (!images && !video) return 'Keine';
  return [images ? `${images} ${images === 1 ? 'Bild' : 'Bilder'}` : null, video ? '1 Video' : null].filter(Boolean).join(', ');
}
const isoToGerman = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '');
const inDays = (days: number) => isoToGerman(new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10));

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
  const [step, setStep] = useState<Step>('title');
  const [saving, setSaving] = useState(false);
  const [ready, setReady] = useState<{ id: string; title: string } | null>(null);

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

  const openNew = () => { setForm(EMPTY_FORM); setStep('title'); };
  const openEdit = (c: Campaign) => {
    setForm({ id: c.id, title: c.title, description: c.description, goal: String(c.goal_cents / 100).replace('.', ','), endsOn: isoToGerman(c.ends_on), media: slotsFromMedia(c.media) });
    setStep('review');
  };
  const close = () => setForm(null);

  const stepIndex = STEPS.indexOf(step);
  const back = () => (stepIndex === 0 || (form?.id && step === 'review') ? close() : setStep(STEPS[stepIndex - 1]));

  /** Checks the current step; null = fine, otherwise the message. */
  const problem = (f: Form, s: Step): string | null => {
    if (s === 'title' && f.title.trim().length < 3) return 'Gebt eurer Aktion einen Namen (mindestens 3 Zeichen).';
    if (s === 'goal' && !parseEuroInput(f.goal)) return 'Wie viel wollt ihr sammeln? Zum Beispiel 800.';
    if (s === 'media' && isUploading(f.media)) return 'Einen Moment, die Dateien werden noch hochgeladen.';
    if (s === 'end' && f.endsOn.trim() && !germanToIso(f.endsOn)) return 'Bitte als TT.MM.JJJJ eingeben oder „Ohne Enddatum“ wählen.';
    return null;
  };
  const next = () => {
    if (!form) return;
    const p = problem(form, step);
    if (p) { Alert.alert('Noch nicht ganz', p); return; }
    setStep(form.id ? 'review' : STEPS[stepIndex + 1]);
  };

  const save = async () => {
    if (!signer || !orgId || !form) return;
    for (const s of STEPS) { const p = problem(form, s); if (p) { setStep(s); Alert.alert('Noch nicht ganz', p); return; } }
    setSaving(true);
    const r = await saveCampaign(signer, orgId, {
      id: form.id, title: form.title.trim(), description: form.description.trim(),
      goal_cents: parseEuroInput(form.goal)!, ends_on: form.endsOn.trim() ? germanToIso(form.endsOn) : null,
      media: mediaFromSlots(form.media),
    });
    setSaving(false);
    if (!r.ok) { Alert.alert('Nicht gespeichert', r.message); return; }
    const wasNew = !form.id;
    const title = form.title.trim();
    setForm(null);
    await load();
    if (wasNew) setReady({ id: r.data.campaign_id, title });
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

  const share = (id: string, title: string) =>
    void Share.share({ message: `${title}${activeAccount?.name ? ` – ${activeAccount.name}` : ''}. Hilf mit: ${campaignWebUrl(id)}` });

  const canCreate = enabled && paymentsReady;
  const openCount = campaigns?.filter((c) => c.open).length ?? 0;

  const content = () => {
    if (!orgId) return <Text style={[styles.noOrg, { color: colors.textSecondary }]}>Wechsle zuerst zu deiner Organisation (Profil → Account wechseln).</Text>;
    if (error) return <Text style={[styles.empty, { color: colors.error }]}>{error}</Text>;
    if (!campaigns) return <CardSkeleton cards={2} height={190} />;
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
      <Pressable
        key={c.id}
        onPress={() => router.push({ pathname: '/aktion/[id]', params: { id: c.id } } as never)}
        accessibilityRole="button"
        style={({ pressed }) => [styles.card, { backgroundColor: colors.surface, opacity: pressed ? 0.85 : 1 }]}
      >
        {coverOf(c) ? <Image source={{ uri: coverOf(c) ?? undefined }} style={styles.cover} contentFit="cover" /> : null}
        <View style={styles.cardHead}>
          <Text style={[styles.cardTitle, { color: colors.textPrimary }]} numberOfLines={2}>{c.title}</Text>
          <View style={[styles.status, { backgroundColor: c.open ? colors.background : 'transparent' }]}>
            <Text style={[styles.statusText, { color: c.open ? colors.textPrimary : colors.textTertiary }]}>{c.open ? 'Läuft' : 'Beendet'}</Text>
          </View>
        </View>
        <CampaignProgress campaign={c} />
        {c.open ? (
          <View style={styles.cardActions}>
            <Pressable onPress={() => openEdit(c)} accessibilityRole="button" style={[styles.cardBtn, { borderColor: colors.border, backgroundColor: colors.background }]}>
              <Text style={[styles.cardBtnText, { color: colors.textPrimary }]}>Bearbeiten</Text>
            </Pressable>
            <Pressable onPress={() => share(c.id, c.title)} accessibilityRole="button" style={[styles.cardBtn, { borderColor: colors.border, backgroundColor: colors.background }]}>
              <Text style={[styles.cardBtnText, { color: colors.textPrimary }]}>Teilen</Text>
            </Pressable>
          </View>
        ) : null}
        {c.open ? (
          <Pressable onPress={() => end(c)} accessibilityRole="button" hitSlop={6} style={styles.endBtn}>
            <Text style={[styles.endText, { color: colors.textSecondary }]}>Aktion beenden</Text>
          </Pressable>
        ) : null}
      </Pressable>
    ));
  };

  // ── Wizard ───────────────────────────────────────────────────────────────
  const stepBody = (f: Form) => {
    const set = (patch: Partial<Form>) => setForm({ ...f, ...patch });
    switch (step) {
      case 'title':
        return (
          <>
            <Text style={[styles.stepTitle, { color: colors.textPrimary }]}>Wofür sammelt ihr?</Text>
            <Text style={[styles.stepText, { color: colors.textSecondary }]}>Ein kurzer, klarer Name. So erscheint die Aktion auf eurem Profil und im geteilten Link.</Text>
            <FormInput label="Name der Aktion" value={f.title} onChangeText={(t) => set({ title: t })} placeholder="z. B. Neue Trikots für die E-Jugend" maxLength={80} autoFocus />
            <View style={styles.ideas}>
              {TITLE_IDEAS.map((t) => (
                <Pressable key={t} onPress={() => set({ title: t })} style={[styles.idea, { borderColor: colors.border }]} accessibilityRole="button">
                  <Text style={[styles.ideaText, { color: colors.textPrimary }]}>{t}</Text>
                </Pressable>
              ))}
            </View>
          </>
        );
      case 'goal':
        return (
          <>
            <Text style={[styles.stepTitle, { color: colors.textPrimary }]}>Wie viel braucht ihr?</Text>
            <Text style={[styles.stepText, { color: colors.textSecondary }]}>Ein ehrliches Ziel motiviert. Ihr könnt es später noch anpassen.</Text>
            <FormInput label="Ziel" suffix="EUR" value={f.goal} onChangeText={(t) => set({ goal: t })} placeholder="800" keyboardType="decimal-pad" maxLength={10} autoFocus style={styles.bigInput} />
            <View style={styles.ideas}>
              {GOAL_IDEAS.map((g) => (
                <Pressable key={g} onPress={() => set({ goal: String(g) })} style={[styles.idea, { borderColor: colors.border }]} accessibilityRole="button">
                  <Text style={[styles.ideaText, { color: colors.textPrimary }]}>{euroShort(g * 100)}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={[styles.hint, { color: colors.textTertiary }]}>Gebühr: 2 % + 0,10 € pro Unterstützung, dazu die Stripe-Gebühr. Das Geld geht direkt auf euer Konto und erscheint in eurer Kasse.</Text>
          </>
        );
      case 'story':
        return (
          <>
            <Text style={[styles.stepTitle, { color: colors.textPrimary }]}>Erzählt eure Geschichte</Text>
            <Text style={[styles.stepText, { color: colors.textSecondary }]}>Wer seid ihr, warum jetzt, und was passiert genau mit dem Geld? Zwei, drei Sätze reichen.</Text>
            <FormInput label="Geschichte" value={f.description} onChangeText={(t) => set({ description: t })} placeholder="Unsere E-Jugend spielt seit fünf Jahren in denselben Trikots …" maxLength={2000} multiline style={{ minHeight: 160 }} autoFocus />
          </>
        );
      case 'media':
        return (
          <>
            <Text style={[styles.stepTitle, { color: colors.textPrimary }]}>Bilder und Video</Text>
            <Text style={[styles.stepText, { color: colors.textSecondary }]}>Zeigt, wofür ihr sammelt: das alte Trikot, die Mannschaft, den Ort. Aktionen mit Bild bekommen deutlich mehr Unterstützung.</Text>
            {signer ? (
              <CampaignMediaEditor
                slots={f.media}
                wallet={signer.address}
                update={(fn) => setForm((cur) => (cur ? { ...cur, media: fn(cur.media) } : cur))}
              />
            ) : null}
          </>
        );
      case 'end':
        return (
          <>
            <Text style={[styles.stepTitle, { color: colors.textPrimary }]}>Bis wann sammelt ihr?</Text>
            <Text style={[styles.stepText, { color: colors.textSecondary }]}>Ein Enddatum schafft Schwung. Ihr könnt die Aktion auch jederzeit selbst beenden.</Text>
            <View style={styles.ideas}>
              {END_IDEAS.map((e) => {
                const value = e.days === null ? '' : inDays(e.days);
                const active = f.endsOn === value;
                return (
                  <Pressable key={e.label} onPress={() => set({ endsOn: value })} accessibilityRole="radio" accessibilityState={{ selected: active }}
                    style={[styles.idea, { borderColor: active ? colors.primary : colors.border, borderWidth: active ? 1.5 : 1 }]}>
                    <Text style={[styles.ideaText, { color: colors.textPrimary }]}>{e.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <FormInput label="Oder ein eigenes Datum" value={f.endsOn} onChangeText={(t) => set({ endsOn: t })} placeholder="TT.MM.JJJJ" keyboardType="numbers-and-punctuation" maxLength={10} />
          </>
        );
      case 'review': {
        const rows: { s: Step; label: string; value: string }[] = [
          { s: 'title', label: 'Name', value: f.title.trim() || '–' },
          { s: 'goal', label: 'Ziel', value: parseEuroInput(f.goal) ? euroShort(parseEuroInput(f.goal)!) : '–' },
          { s: 'story', label: 'Geschichte', value: f.description.trim() || 'Ohne Text' },
          { s: 'media', label: 'Bilder & Video', value: mediaSummary(f.media) },
          { s: 'end', label: 'Ende', value: f.endsOn.trim() || 'Ohne Enddatum' },
        ];
        return (
          <>
            <Text style={[styles.stepTitle, { color: colors.textPrimary }]}>{f.id ? 'Aktion bearbeiten' : 'Alles richtig?'}</Text>
            <Text style={[styles.stepText, { color: colors.textSecondary }]}>Tippe auf eine Zeile, um sie zu ändern.</Text>
            {rows.map((r) => (
              <Pressable key={r.s} onPress={() => setStep(r.s)} accessibilityRole="button" style={[styles.reviewRow, { borderBottomColor: colors.border }]}>
                <Text style={[styles.reviewLabel, { color: colors.textSecondary }]}>{r.label}</Text>
                <Text style={[styles.reviewValue, { color: colors.textPrimary }]} numberOfLines={3}>{r.value}</Text>
              </Pressable>
            ))}
          </>
        );
      }
    }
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
      </ScrollView>
      {canCreate && campaigns && openCount < 3 ? (
        <View style={[styles.footer, { borderTopColor: colors.border }]}>
          <Pressable onPress={openNew} accessibilityRole="button" style={[styles.cta, { backgroundColor: colors.primary }]}>
            <Text style={[styles.ctaText, { color: colors.onPrimary }]}>Neue Aktion starten</Text>
          </Pressable>
        </View>
      ) : null}

      <Modal visible={form !== null} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
        {form ? (
          <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
            <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
              <View style={styles.wizardHead}>
                <Pressable onPress={back} hitSlop={8} accessibilityRole="button" accessibilityLabel="Zurück" style={styles.back}>
                  <ChevronLeftIcon width={24} height={24} color={colors.textPrimary} />
                </Pressable>
                {!form.id && step !== 'review' ? (
                  <Text style={[styles.stepCount, { color: colors.textSecondary }]}>{`${stepIndex + 1} von ${INPUT_STEPS}`}</Text>
                ) : <View />}
                <Pressable onPress={close} hitSlop={8} accessibilityRole="button" style={styles.back}>
                  <Text style={[styles.closeText, { color: colors.textSecondary }]}>Abbrechen</Text>
                </Pressable>
              </View>
              {!form.id ? (
                <View style={[styles.stepTrack, { backgroundColor: colors.border }]}>
                  <View style={[styles.stepFill, { backgroundColor: colors.primary, width: `${((stepIndex + 1) / STEPS.length) * 100}%` }]} />
                </View>
              ) : null}
              <ScrollView contentContainerStyle={styles.wizardBody} keyboardShouldPersistTaps="handled">
                {stepBody(form)}
              </ScrollView>
              <View style={styles.wizardFoot}>
                {step === 'review' ? (
                  <Pressable onPress={() => void save()} disabled={saving} accessibilityRole="button"
                    style={[styles.cta, { backgroundColor: colors.primary, opacity: saving ? 0.6 : 1 }]}>
                    {saving ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={[styles.ctaText, { color: colors.onPrimary }]}>{form.id ? 'Speichern' : 'Aktion starten'}</Text>}
                  </Pressable>
                ) : (
                  <Pressable onPress={next} accessibilityRole="button" style={[styles.cta, { backgroundColor: colors.primary }]}>
                    <Text style={[styles.ctaText, { color: colors.onPrimary }]}>{form.id ? 'Übernehmen' : (step === 'story' && !form.description.trim()) || (step === 'media' && !form.media.length) ? 'Überspringen' : 'Weiter'}</Text>
                  </Pressable>
                )}
              </View>
            </KeyboardAvoidingView>
          </SafeAreaView>
        ) : null}
      </Modal>

      <Modal visible={ready !== null} animationType="fade" onRequestClose={() => setReady(null)}>
        <SafeAreaView style={[styles.container, styles.readyWrap, { backgroundColor: colors.background }]}>
          <View style={styles.readyBody}>
            <Image source={ILLUSTRATION} style={styles.readyImage} contentFit="contain" />
            <Text style={[styles.readyTitle, { color: colors.textPrimary }]}>Eure Aktion ist bereit zum Teilen</Text>
            <Text style={[styles.stepText, styles.centerText, { color: colors.textSecondary }]}>
              Die ersten Unterstützer:innen kommen fast immer aus dem eigenen Umfeld. Schickt den Link in eure Gruppen – unterstützen geht auch ohne App.
            </Text>
          </View>
          <View style={styles.readyFoot}>
            <Pressable onPress={() => { if (ready) share(ready.id, ready.title); setReady(null); }} accessibilityRole="button" style={[styles.cta, { backgroundColor: colors.primary }]}>
              <Text style={[styles.ctaText, { color: colors.onPrimary }]}>Aktion teilen</Text>
            </Pressable>
            <Pressable onPress={() => setReady(null)} accessibilityRole="button" style={styles.textBtn}>
              <Text style={[styles.closeText, { color: colors.textSecondary }]}>Später</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  noOrg: { fontSize: 15, lineHeight: 21, textAlign: 'center', marginTop: 40, fontFamily: 'MonaSans-Regular' },
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  back: { minWidth: 40 },
  headerTitle: { fontSize: 18, fontFamily: 'MonaSansSemiCondensed-Bold' },
  list: { padding: 16, gap: 12, paddingBottom: 40 },
  emptyState: { alignItems: 'center', paddingTop: 16 },
  emptyImage: { width: 180, height: 180, marginBottom: 12 },
  emptyTitle: { fontSize: 20, marginBottom: 6, fontFamily: 'MonaSansSemiCondensed-Bold' },
  empty: { fontSize: 15, lineHeight: 21, textAlign: 'center', fontFamily: 'MonaSans-Regular' },
  card: { borderRadius: 16, padding: 16, gap: 14 },
  cover: { height: 150, borderRadius: 12, marginBottom: -2 },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  cardTitle: { flex: 1, fontSize: 17, lineHeight: 22, fontFamily: 'MonaSans-SemiBold' },
  status: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  statusText: { fontSize: 12, fontFamily: 'MonaSans-SemiBold' },
  cardActions: { flexDirection: 'row', gap: 10 },
  cardBtn: { flex: 1, borderWidth: 1, borderRadius: 12, paddingVertical: 11, alignItems: 'center' },
  cardBtnText: { fontSize: 14, fontFamily: 'MonaSans-SemiBold' },
  endBtn: { alignSelf: 'center', marginTop: -4 },
  endText: { fontSize: 13, fontFamily: 'MonaSans-Medium' },
  footer: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 14, borderTopWidth: StyleSheet.hairlineWidth },
  cta: { borderRadius: 999, paddingVertical: 15, alignItems: 'center' },
  ctaText: { fontSize: 16, fontFamily: 'MonaSans-SemiBold' },
  hint: { fontSize: 12, lineHeight: 17, fontFamily: 'MonaSans-Regular' },
  wizardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12 },
  stepCount: { fontSize: 14, fontFamily: 'MonaSans-Medium' },
  closeText: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  stepTrack: { height: 3, marginHorizontal: 20, borderRadius: 2, overflow: 'hidden' },
  stepFill: { height: '100%', borderRadius: 2 },
  wizardBody: { padding: 20, gap: 14 },
  wizardFoot: { paddingHorizontal: 20, paddingBottom: 16, paddingTop: 8 },
  stepTitle: { fontSize: 28, lineHeight: 33, fontFamily: 'MonaSansSemiCondensed-Bold' },
  stepText: { fontSize: 15, lineHeight: 22, fontFamily: 'MonaSans-Regular' },
  bigInput: { fontSize: 28, fontFamily: 'MonaSans-SemiBold' },
  ideas: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  idea: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 },
  ideaText: { fontSize: 14, fontFamily: 'MonaSans-Medium' },
  reviewRow: { paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, gap: 4 },
  reviewLabel: { fontSize: 13, fontFamily: 'MonaSans-Medium' },
  reviewValue: { fontSize: 16, lineHeight: 22, fontFamily: 'MonaSans-Regular' },
  readyWrap: { justifyContent: 'space-between' },
  readyBody: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 14 },
  readyImage: { width: 200, height: 200 },
  readyTitle: { fontSize: 28, lineHeight: 33, textAlign: 'center', fontFamily: 'MonaSansSemiCondensed-Bold' },
  centerText: { textAlign: 'center' },
  readyFoot: { paddingHorizontal: 20, paddingBottom: 16, gap: 4 },
  textBtn: { paddingVertical: 12, alignItems: 'center' },
});
