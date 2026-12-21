// One Unterstützen-Aktion: goal, progress, the story, who supported, and a one-off support by Stripe
// Checkout on the org's account. Opened from the org profile, a push, or roebel://aktion/<id> after
// Checkout. The same Aktion has a public web page for sharing (/aktion/<id>).
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, Alert, Pressable, ScrollView, Share, StyleSheet, Switch, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { useUser } from '@/context/UserContext';
import { CampaignProgress } from '@/components/org/CampaignCard';
import {
  campaignWebUrl, euroShort, fetchCampaign, openSupportCheckout, startSupport, SUPPORT_PRESETS_CENTS,
  type Campaign, type Supporter,
} from '@/lib/org-campaigns';
import { parseEuroInput } from '@/lib/org-fund';
import ChevronLeftIcon from '@/assets/icons/chevron-left.svg';

const ILLUSTRATION = require('@/assets/illustration/campaign.webp');

export default function CampaignScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const { user } = useUser();
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [supporters, setSupporters] = useState<Supporter[]>([]);
  const [missing, setMissing] = useState(false);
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
    const result = await openSupportCheckout(r.data.url);
    await load();
    setBusy(false);
    if (result === 'paid') { setMessage(''); Alert.alert('Danke!', `Du unterstützt „${campaign.title}“.`); }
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
        <Pressable onPress={share} hitSlop={8} accessibilityRole="button">
          <Text style={[styles.headerAction, { color: colors.textPrimary }]}>Teilen</Text>
        </Pressable>
      ) : null}
    </View>
  );

  if (!campaign) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
        {header}
        {missing
          ? <Text style={[styles.empty, { color: colors.textSecondary }]}>Diese Aktion gibt es nicht mehr.</Text>
          : <ActivityIndicator style={styles.loader} color={colors.primary} />}
      </SafeAreaView>
    );
  }

  const canSupport = campaign.open && campaign.payments_ready;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {header}
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Image source={ILLUSTRATION} style={styles.illustration} contentFit="contain" accessibilityIgnoresInvertColors />
        <Pressable onPress={() => router.push({ pathname: '/account/[id]', params: { id: campaign.account_id } } as never)} accessibilityRole="link">
          <Text style={[styles.org, { color: colors.textSecondary }]}>{campaign.org_name}</Text>
        </Pressable>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{campaign.title}</Text>
        <CampaignProgress campaign={campaign} />
        {campaign.description ? (
          <Text style={[styles.body, { color: colors.textPrimary }]}>{campaign.description}</Text>
        ) : null}

        {canSupport ? (
          <View style={[styles.form, { backgroundColor: colors.surface }]}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Unterstützen</Text>
            <View style={styles.chips}>
              {SUPPORT_PRESETS_CENTS.map((p) => (
                <Pressable key={p} onPress={() => { setPreset(p); setCustom(''); }} accessibilityRole="radio"
                  accessibilityState={{ selected: preset === p }}
                  style={[styles.chip, { backgroundColor: preset === p ? colors.textPrimary : colors.background }]}>
                  <Text style={[styles.chipText, { color: preset === p ? colors.background : colors.textPrimary }]}>{euroShort(p)}</Text>
                </Pressable>
              ))}
              <TextInput
                value={custom}
                onChangeText={(t) => { setCustom(t); setPreset(null); }}
                placeholder="Anderer Betrag"
                placeholderTextColor={colors.textTertiary}
                keyboardType="decimal-pad"
                maxLength={8}
                accessibilityLabel="Anderer Betrag in Euro"
                style={[styles.customInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.background }]}
              />
            </View>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Dein Name (optional)"
              placeholderTextColor={colors.textTertiary}
              maxLength={40}
              style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.background }]}
            />
            <View style={styles.switchRow}>
              <Text style={[styles.switchText, { color: colors.textPrimary }]}>Name öffentlich zeigen</Text>
              <Switch value={showName} onValueChange={setShowName} trackColor={{ true: colors.primary, false: colors.switchTrackOff }} />
            </View>
            <TextInput
              value={message}
              onChangeText={setMessage}
              placeholder="Nachricht (optional)"
              placeholderTextColor={colors.textTertiary}
              maxLength={200}
              multiline
              style={[styles.input, styles.multiline, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.background }]}
            />
            <Text style={[styles.note, { color: colors.textTertiary }]}>
              {`Das Geld geht direkt an ${campaign.org_name}. Bezahlt wird über Stripe.${showName ? ' Andere sehen deinen Namen, nie den Betrag.' : ` Deinen Namen sieht nur ${campaign.org_name}.`}`}
            </Text>
          </View>
        ) : (
          <Text style={[styles.closed, { color: colors.textSecondary }]}>
            {campaign.open ? 'Unterstützen ist gerade nicht möglich.' : 'Diese Aktion ist beendet. Danke an alle, die unterstützt haben!'}
          </Text>
        )}

        {supporters.length ? (
          <View style={styles.supporters}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Unterstützt von</Text>
            {supporters.map((s, i) => (
              <View key={i} style={[styles.supporter, { borderBottomColor: colors.border }]}>
                <Text style={[styles.supporterName, { color: colors.textPrimary }]}>{s.name}</Text>
                {s.message ? <Text style={[styles.supporterMsg, { color: colors.textSecondary }]}>{`„${s.message}“`}</Text> : null}
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
      {canSupport ? (
        <View style={styles.footer}>
          <Pressable onPress={() => void support()} disabled={busy} accessibilityRole="button"
            style={[styles.cta, { backgroundColor: colors.primary, opacity: busy ? 0.6 : 1 }]}>
            {busy
              ? <ActivityIndicator color={colors.onPrimary} />
              : <Text style={[styles.ctaText, { color: colors.onPrimary }]}>{amount ? `${euroShort(amount)} unterstützen` : 'Unterstützen'}</Text>}
          </Pressable>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12 },
  headerAction: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  loader: { marginTop: 60 },
  empty: { textAlign: 'center', marginTop: 60, fontSize: 15, fontFamily: 'MonaSans-Regular' },
  content: { paddingHorizontal: 20, paddingBottom: 32, gap: 12 },
  illustration: { width: 140, height: 140, alignSelf: 'center' },
  org: { fontSize: 14, fontFamily: 'MonaSans-Medium' },
  title: { fontSize: 26, lineHeight: 30, fontFamily: 'MonaSansSemiCondensed-Bold' },
  body: { fontSize: 15, lineHeight: 22, marginTop: 4, fontFamily: 'MonaSans-Regular' },
  form: { borderRadius: 16, padding: 16, gap: 12, marginTop: 8 },
  sectionTitle: { fontSize: 18, fontFamily: 'MonaSansSemiCondensed-Bold' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10 },
  chipText: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  customInput: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, minWidth: 130, fontSize: 15, fontFamily: 'MonaSans-Regular' },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, fontFamily: 'MonaSans-Regular' },
  multiline: { minHeight: 72, textAlignVertical: 'top' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  switchText: { fontSize: 15, fontFamily: 'MonaSans-Medium' },
  note: { fontSize: 12, lineHeight: 17, fontFamily: 'MonaSans-Regular' },
  closed: { fontSize: 15, lineHeight: 21, marginTop: 8, fontFamily: 'MonaSans-Regular' },
  supporters: { marginTop: 12 },
  supporter: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, gap: 2 },
  supporterName: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  supporterMsg: { fontSize: 14, lineHeight: 20, fontFamily: 'MonaSans-Regular' },
  footer: { paddingHorizontal: 20, paddingBottom: 16 },
  cta: { borderRadius: 999, paddingVertical: 14, alignItems: 'center' },
  ctaText: { fontSize: 16, fontFamily: 'MonaSans-SemiBold' },
});
