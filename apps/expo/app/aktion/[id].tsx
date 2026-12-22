// One Unterstützen-Aktion, GoFundMe-style: pictures/video (swipeable), title, a big progress ring, the story, who
// supported (a timeline, never amounts), and one "Unterstützen" button that opens the support sheet
// (amount tiles, name, message) → Stripe Checkout on the org's account → thank-you sheet that asks
// to pass it on. Opened from the org profile, a push, or roebel://aktion/<id> after Checkout. The
// same Aktion has a public web page for sharing (/aktion/<id>).
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Share, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { useUser } from '@/context/UserContext';
import BottomDrawer from '@/components/BottomDrawer';
import { CampaignProgress } from '@/components/org/CampaignCard';
import { DetailSkeleton, FormInput } from '@/components/org/OrgUI';
import { CampaignGallery } from '@/components/org/CampaignMedia';
import {
  campaignWebUrl, euroShort, fetchCampaign, openSupportCheckout, startSupport,
  type Campaign, type Supporter,
} from '@/lib/org-campaigns';
import { parseEuroInput } from '@/lib/org-fund';
import ChevronLeftIcon from '@/assets/icons/chevron-left.svg';

const ILLUSTRATION = require('@/assets/illustration/campaign.webp');
const AMOUNTS_CENTS = [1000, 2500, 5000, 10000];
const STORY_PREVIEW = 280;

function timeAgo(iso: string, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (min < 1) return 'gerade eben';
  if (min < 60) return `vor ${min} Min.`;
  const h = Math.round(min / 60);
  if (h < 24) return `vor ${h} Std.`;
  const d = Math.round(h / 24);
  if (d < 30) return d === 1 ? 'gestern' : `vor ${d} Tagen`;
  return new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
}

export default function CampaignScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const { user } = useUser();
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [supporters, setSupporters] = useState<Supporter[]>([]);
  const [missing, setMissing] = useState(false);
  const [storyOpen, setStoryOpen] = useState(false);

  const [sheet, setSheet] = useState<'support' | 'thanks' | null>(null);
  const [preset, setPreset] = useState<number | null>(2500);
  const [custom, setCustom] = useState('');
  const [name, setName] = useState('');
  const [showName, setShowName] = useState(true);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    const r = await fetchCampaign(id);
    if (!r) { setMissing(true); return; }
    setCampaign(r.campaign);
    setSupporters(r.supporters);
  }, [id]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (user?.display_name) setName((n) => n || user.display_name || ''); }, [user?.display_name]);

  const amount = preset ?? parseEuroInput(custom);

  const support = async () => {
    if (!campaign) return;
    if (!amount || amount < 100 || amount > 100000) { Alert.alert('Betrag', 'Bitte wähle einen Betrag zwischen 1 € und 1.000 €.'); return; }
    setBusy(true);
    const r = await startSupport(campaign.id, { amount_cents: amount, display_name: name, show_name: showName, message });
    if (!r.ok) { setBusy(false); Alert.alert('Nicht möglich', r.message); return; }
    setSheet(null);
    const result = await openSupportCheckout(r.data.url);
    await load();
    setBusy(false);
    if (result === 'paid') { setMessage(''); setSheet('thanks'); }
    else if (result === 'pending') Alert.alert('Zahlung wird geprüft', 'Das dauert meist nur Sekunden.');
  };

  const share = () => {
    if (!campaign) return;
    void Share.share({ message: `${campaign.title} – ${campaign.org_name}. Hilf mit: ${campaignWebUrl(campaign.id)}` });
  };

  const header = (
    <View style={styles.header}>
      <Pressable onPress={() => router.back()} hitSlop={8} accessibilityRole="button" accessibilityLabel="Zurück">
        <ChevronLeftIcon width={24} height={24} color={colors.textPrimary} />
      </Pressable>
      {campaign ? (
        <Pressable onPress={share} hitSlop={8} accessibilityRole="button" style={[styles.headerPill, { backgroundColor: colors.surface }]}>
          <Text style={[styles.headerAction, { color: colors.textPrimary }]}>Teilen</Text>
        </Pressable>
      ) : null}
    </View>
  );

  if (!campaign) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
        {header}
        <View style={styles.content}>
          {missing
            ? <Text style={[styles.empty, { color: colors.textSecondary }]}>Diese Aktion gibt es nicht mehr.</Text>
            : <DetailSkeleton />}
        </View>
      </SafeAreaView>
    );
  }

  const canSupport = campaign.open && campaign.payments_ready;
  const longStory = campaign.description.length > STORY_PREVIEW;
  const story = !longStory || storyOpen ? campaign.description : `${campaign.description.slice(0, STORY_PREVIEW).trimEnd()} …`;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {header}
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <CampaignGallery
          media={campaign.media ?? []}
          fallback={(
            <View style={[styles.hero, { backgroundColor: colors.surface }]}>
              <Image source={ILLUSTRATION} style={styles.illustration} contentFit="contain" accessibilityIgnoresInvertColors />
            </View>
          )}
        />
        <Text style={[styles.title, { color: colors.textPrimary }]}>{campaign.title}</Text>
        <Pressable onPress={() => router.push({ pathname: '/account/[id]', params: { id: campaign.account_id } } as never)} accessibilityRole="link">
          <Text style={[styles.org, { color: colors.textSecondary }]}>
            Gesammelt von <Text style={[styles.orgName, { color: colors.textPrimary }]}>{campaign.org_name}</Text>
          </Text>
        </Pressable>

        <View style={[styles.progressCard, { backgroundColor: colors.surface }]}>
          <CampaignProgress campaign={campaign} size={84} />
        </View>

        {campaign.description ? (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Worum es geht</Text>
            <Text style={[styles.body, { color: colors.textPrimary }]}>{story}</Text>
            {longStory ? (
              <Pressable onPress={() => setStoryOpen((o) => !o)} accessibilityRole="button" hitSlop={6}>
                <Text style={[styles.more, { color: colors.textPrimary }]}>{storyOpen ? 'Weniger' : 'Weiterlesen'}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {!canSupport ? (
          <Text style={[styles.closed, { color: colors.textSecondary }]}>
            {campaign.open ? 'Unterstützen ist gerade nicht möglich.' : 'Diese Aktion ist beendet. Danke an alle, die unterstützt haben!'}
          </Text>
        ) : null}

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
            {supporters.length ? `Unterstützt von ${campaign.supporter_count}` : 'Unterstützung'}
          </Text>
          {supporters.length ? supporters.map((s, i) => (
            <View key={i} style={styles.supporter}>
              <View style={[styles.supporterDot, { backgroundColor: colors.surface }]}>
                <Text style={[styles.supporterInitial, { color: colors.textPrimary }]}>{(s.name || '?').slice(0, 1).toUpperCase()}</Text>
              </View>
              <View style={styles.supporterText}>
                <Text style={[styles.supporterName, { color: colors.textPrimary }]}>
                  {s.name} <Text style={[styles.supporterVerb, { color: colors.textSecondary }]}>hat unterstützt · {timeAgo(s.at)}</Text>
                </Text>
                {s.message ? <Text style={[styles.supporterMsg, { color: colors.textSecondary }]}>{`„${s.message}“`}</Text> : null}
              </View>
            </View>
          )) : (
            <Text style={[styles.body, { color: colors.textSecondary }]}>
              {canSupport ? 'Noch niemand. Mach den Anfang – jeder Euro bringt euch näher ans Ziel.' : 'Noch keine Unterstützung.'}
            </Text>
          )}
        </View>
      </ScrollView>

      {canSupport ? (
        <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.background }]}>
          <Pressable onPress={() => setSheet('support')} accessibilityRole="button" style={[styles.cta, { backgroundColor: colors.primary }]}>
            <Text style={[styles.ctaText, { color: colors.onPrimary }]}>Unterstützen</Text>
          </Pressable>
        </View>
      ) : null}

      <BottomDrawer visible={sheet === 'support'} onClose={() => setSheet(null)} keyboardAware>
        <View style={styles.sheet}>
          <Text style={[styles.sheetTitle, { color: colors.textPrimary }]}>Wie viel möchtest du geben?</Text>
          <View style={styles.amounts}>
            {AMOUNTS_CENTS.map((p) => {
              const active = preset === p;
              return (
                <Pressable
                  key={p}
                  onPress={() => { setPreset(p); setCustom(''); }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  style={[styles.amount, { borderColor: active ? colors.primary : colors.border, borderWidth: active ? 1.5 : 1 }]}
                >
                  <Text style={[styles.amountText, { color: colors.textPrimary }]}>{euroShort(p)}</Text>
                </Pressable>
              );
            })}
          </View>
          <FormInput
            label="Anderer Betrag"
            suffix="EUR"
            value={custom}
            onChangeText={(t) => { setCustom(t); setPreset(t ? null : 2500); }}
            placeholder="z. B. 15"
            keyboardType="decimal-pad"
            maxLength={8}
          />
          <FormInput label="Dein Name (optional)" value={name} onChangeText={setName} maxLength={40} />
          <View style={styles.switchRow}>
            <Text style={[styles.switchText, { color: colors.textPrimary }]}>Name öffentlich zeigen</Text>
            <Switch value={showName} onValueChange={setShowName} trackColor={{ true: colors.primary, false: colors.switchTrackOff }} />
          </View>
          <FormInput label="Nachricht (optional)" value={message} onChangeText={setMessage} maxLength={200} multiline style={{ minHeight: 72 }} />
          <Text style={[styles.note, { color: colors.textTertiary }]}>
            {`Das Geld geht direkt an ${campaign.org_name}. Bezahlt wird über Stripe.${showName ? ' Andere sehen deinen Namen, nie den Betrag.' : ` Deinen Namen sieht nur ${campaign.org_name}.`}`}
          </Text>
          <Pressable onPress={() => void support()} disabled={busy} accessibilityRole="button"
            style={[styles.cta, { backgroundColor: colors.primary, opacity: busy ? 0.6 : 1 }]}>
            {busy
              ? <ActivityIndicator color={colors.onPrimary} />
              : <Text style={[styles.ctaText, { color: colors.onPrimary }]}>{amount ? `Weiter mit ${euroShort(amount)}` : 'Betrag wählen'}</Text>}
          </Pressable>
        </View>
      </BottomDrawer>

      <BottomDrawer visible={sheet === 'thanks'} onClose={() => setSheet(null)}>
        <View style={[styles.sheet, styles.thanks]}>
          <Image source={ILLUSTRATION} style={styles.thanksImage} contentFit="contain" />
          <Text style={[styles.sheetTitle, styles.center, { color: colors.textPrimary }]}>Danke für deine Unterstützung!</Text>
          <Text style={[styles.body, styles.center, { color: colors.textSecondary }]}>
            {`${campaign.org_name} kommt dem Ziel näher. Erzähl es weiter – geteilte Aktionen bekommen viel mehr Unterstützung.`}
          </Text>
          <Pressable onPress={() => { setSheet(null); share(); }} accessibilityRole="button" style={[styles.cta, styles.fullWidth, { backgroundColor: colors.primary }]}>
            <Text style={[styles.ctaText, { color: colors.onPrimary }]}>Aktion teilen</Text>
          </Pressable>
          <Pressable onPress={() => setSheet(null)} accessibilityRole="button" style={styles.textBtn}>
            <Text style={[styles.textBtnLabel, { color: colors.textSecondary }]}>Schließen</Text>
          </Pressable>
        </View>
      </BottomDrawer>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 },
  headerPill: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  headerAction: { fontSize: 14, fontFamily: 'MonaSans-SemiBold' },
  empty: { textAlign: 'center', marginTop: 60, fontSize: 15, fontFamily: 'MonaSans-Regular' },
  content: { paddingHorizontal: 20, paddingBottom: 32, gap: 14 },
  hero: { borderRadius: 20, alignItems: 'center', justifyContent: 'center', paddingVertical: 20 },
  illustration: { width: 150, height: 150 },
  title: { fontSize: 26, lineHeight: 31, fontFamily: 'MonaSansSemiCondensed-Bold', marginTop: 4 },
  org: { fontSize: 14, fontFamily: 'MonaSans-Regular', marginTop: -6 },
  orgName: { fontFamily: 'MonaSans-SemiBold' },
  progressCard: { borderRadius: 16, padding: 16 },
  section: { gap: 10, marginTop: 6 },
  sectionTitle: { fontSize: 18, fontFamily: 'MonaSansSemiCondensed-Bold' },
  body: { fontSize: 15, lineHeight: 22, fontFamily: 'MonaSans-Regular' },
  more: { fontSize: 15, fontFamily: 'MonaSans-SemiBold', textDecorationLine: 'underline' },
  closed: { fontSize: 15, lineHeight: 21, fontFamily: 'MonaSans-Regular' },
  supporter: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  supporterDot: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  supporterInitial: { fontSize: 14, fontFamily: 'MonaSans-SemiBold' },
  supporterText: { flex: 1, gap: 2, paddingTop: 2 },
  supporterName: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  supporterVerb: { fontSize: 14, fontFamily: 'MonaSans-Regular' },
  supporterMsg: { fontSize: 14, lineHeight: 20, fontFamily: 'MonaSans-Regular' },
  footer: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14, borderTopWidth: StyleSheet.hairlineWidth },
  cta: { borderRadius: 999, paddingVertical: 15, alignItems: 'center' },
  ctaText: { fontSize: 16, fontFamily: 'MonaSans-SemiBold' },
  sheet: { padding: 20, gap: 12 },
  sheetTitle: { fontSize: 22, lineHeight: 27, fontFamily: 'MonaSansSemiCondensed-Bold' },
  amounts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  amount: { width: '48.5%', borderRadius: 14, paddingVertical: 16, alignItems: 'center' },
  amountText: { fontSize: 18, fontFamily: 'MonaSans-SemiBold' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  switchText: { fontSize: 15, fontFamily: 'MonaSans-Medium' },
  note: { fontSize: 12, lineHeight: 17, fontFamily: 'MonaSans-Regular' },
  thanks: { alignItems: 'center' },
  thanksImage: { width: 140, height: 140 },
  center: { textAlign: 'center' },
  fullWidth: { alignSelf: 'stretch', marginTop: 6 },
  textBtn: { paddingVertical: 8 },
  textBtnLabel: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
});
