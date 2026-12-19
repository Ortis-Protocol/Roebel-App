import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack, useRouter, type Href } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import * as Haptics from 'expo-haptics';
import { Feather } from '@expo/vector-icons';
import { useSnackbar } from '@/context/SnackbarContext';
import { useChatAccount } from '@/context/ChatContext';
import { BlackPillButton, BotAvatar, GlassCircleButton, chatFont, useChatTokens } from '@/components/chat';
import { MECKY_AVATAR_SPEC } from '@/lib/chat/avatar-picture';
import {
  ChatApiError, cancelSubscription, fetchSubscription, startSubscription,
  type ChatPlanId, type ChatPlanOffer, type ChatSubscriptionState,
} from '@/lib/chat/api';

const AGB_URL = 'https://www.roebel.app/agb';
const DATENSCHUTZ_URL = 'https://www.roebel.app/datenschutz';
const RETURN_URL = 'roebel://chat/ultra';

/** Shown until the server answers, and on a server that does not know the plans yet. */
const FALLBACK_PLANS: ChatPlanOffer[] = [
  { id: 'plus', name: 'Plus', priceCents: 500 },
  { id: 'pro', name: 'Pro', priceCents: 1500 },
  { id: 'ultra', name: 'Ultra', priceCents: 2500 },
];

/** What each plan adds over the free allowance (mirrors the server's daily limits). */
const PLAN_BENEFIT: Record<ChatPlanId, string> = {
  plus: '10-mal so viel wie kostenlos · 30 Bilder am Tag',
  pro: '20-mal so viel wie kostenlos · 60 Bilder am Tag',
  ultra: '40-mal so viel wie kostenlos · 100 Bilder am Tag',
};

function euro(cents: number): string {
  const whole = cents % 100 === 0;
  return `${(cents / 100).toFixed(whole ? 0 : 2).replace('.', ',')} €`;
}

function dateLabel(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** AI plans: pick one of three monthly plans, pay by card (Stripe Checkout), cancel here. */
export default function ChatPlansScreen() {
  const t = useChatTokens();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { showSnackbar } = useSnackbar();
  const account = useChatAccount();

  const [state, setState] = useState<ChatSubscriptionState | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [picked, setPicked] = useState<ChatPlanId>('plus');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (): Promise<ChatSubscriptionState | null> => {
    if (!account) return null;
    try {
      const next = await fetchSubscription(account);
      setState(next);
      setLoadFailed(false);
      return next;
    } catch {
      setLoadFailed(true);
      return null;
    }
  }, [account]);

  useEffect(() => {
    if (!account) return;
    let alive = true;
    fetchSubscription(account).then(
      (next) => { if (alive) { setState(next); setLoadFailed(false); } },
      () => { if (alive) setLoadFailed(true); },
    );
    return () => { alive = false; };
  }, [account]);

  const close = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/chat' as Href);
  };

  const plans = state?.plans.length ? state.plans : FALLBACK_PLANS;
  const sub = state?.subscription ?? null;
  const subPlan = sub ? plans.find((p) => p.id === sub.plan) ?? null : null;
  const pickedPlan = plans.find((p) => p.id === picked) ?? plans[0];
  const available = !!account && state?.enabled === true;

  const subscribe = async () => {
    if (!account || busy) return;
    setBusy(true);
    try {
      const url = await startSubscription(account, pickedPlan.id);
      await WebBrowser.openAuthSessionAsync(url, RETURN_URL, { showInRecents: true });
      const next = await load();
      if (next?.subscription) showSnackbar({ message: `${pickedPlan.name} ist aktiv` });
    } catch (err) {
      showSnackbar({ message: err instanceof ChatApiError ? err.message : 'Das hat gerade nicht geklappt.' });
    } finally {
      setBusy(false);
    }
  };

  const changeCancel = async (resume: boolean) => {
    if (!account || busy) return;
    setBusy(true);
    try {
      const next = await cancelSubscription(account, resume);
      setState((s) => (s ? { ...s, subscription: next } : s));
      showSnackbar({ message: resume ? 'Dein Abo läuft weiter' : 'Dein Abo ist gekündigt' });
    } catch (err) {
      showSnackbar({ message: err instanceof ChatApiError ? err.message : 'Das hat gerade nicht geklappt.' });
    } finally {
      setBusy(false);
    }
  };

  const confirmCancel = () => {
    const until = dateLabel(sub?.renewsAt ?? null);
    Alert.alert(
      'Abo kündigen?',
      until ? `Dein Abo läuft noch bis zum ${until} und endet dann.` : 'Dein Abo endet zum Ende des bezahlten Monats.',
      [
        { text: 'Behalten', style: 'cancel' },
        { text: 'Kündigen', style: 'destructive', onPress: () => void changeCancel(false) },
      ],
    );
  };

  return (
    <>
      <Stack.Screen options={{ presentation: 'modal', headerShown: false }} />
      <ScrollView
        style={[styles.root, { backgroundColor: t.sheetBackground }]}
        contentContainerStyle={{ paddingTop: Platform.OS === 'ios' ? 0 : insets.top, paddingBottom: insets.bottom + 24 }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <GlassCircleButton tone="grey" size={42} accessibilityLabel="Schließen" onPress={close}>
            <Feather name="x" size={24} color={t.icon} />
          </GlassCircleButton>
          <Text style={[styles.headerTitle, { color: t.textPrimary }]}>{sub ? 'Dein Abo' : 'Abo wählen'}</Text>
        </View>

        <View style={styles.content}>
          <BotAvatar spec={MECKY_AVATAR_SPEC} name="Mecky" size={74} style={styles.avatar} />

          {state === null && !loadFailed ? (
            <ActivityIndicator color={t.textSecondary} style={styles.loading} />
          ) : sub && subPlan ? (
            <>
              <Text style={[styles.title, { color: t.textPrimary }]}>{subPlan.name} ist aktiv</Text>
              <Text style={[styles.subtitle, { color: t.textSecondary }]}>{PLAN_BENEFIT[subPlan.id]}</Text>

              <View style={[styles.summary, { backgroundColor: t.groupedBackground }]}>
                <SummaryRow label="Preis" value={`${euro(subPlan.priceCents)} im Monat`} />
                <SummaryRow
                  label={sub.cancelAtPeriodEnd ? 'Endet am' : 'Verlängert sich am'}
                  value={dateLabel(sub.renewsAt) ?? '–'}
                />
                {sub.status === 'past_due' ? (
                  <Text style={[styles.notice, { color: t.textSecondary }]}>
                    Die letzte Abbuchung hat nicht geklappt. Stripe versucht es erneut.
                  </Text>
                ) : null}
              </View>

              {sub.cancelAtPeriodEnd ? (
                <BlackPillButton label="Kündigung zurücknehmen" onPress={() => void changeCancel(true)} loading={busy} style={styles.cta} />
              ) : (
                <Pressable accessibilityRole="button" onPress={confirmCancel} disabled={busy} hitSlop={8} style={styles.cancel}>
                  <Text style={[styles.cancelText, { color: t.textSecondary }]}>Abo kündigen</Text>
                </Pressable>
              )}
              <Text style={[styles.legal, { color: t.textTertiary }]}>
                Zum Wechseln kündigst du dein Abo und wählst danach ein neues.
              </Text>
            </>
          ) : (
            <>
              <Text style={[styles.title, { color: t.textPrimary }]}>Mehr mit Mecky</Text>
              <Text style={[styles.subtitle, { color: t.textSecondary }]}>
                Mit einem Abo wächst dein Tageskontingent für Chat, Bilder und Agenten.
              </Text>

              <View accessibilityRole="radiogroup" style={styles.plans}>
                {plans.map((p) => {
                  const selected = p.id === pickedPlan.id;
                  return (
                    <Pressable
                      key={p.id}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        setPicked(p.id);
                      }}
                      style={[
                        styles.plan,
                        { backgroundColor: t.groupedBackground, borderColor: selected ? t.primaryButton : 'transparent' },
                      ]}
                    >
                      <View style={styles.planText}>
                        <Text style={[styles.planName, { color: t.textPrimary }]}>{p.name}</Text>
                        <Text style={[styles.planBenefit, { color: t.textSecondary }]}>{PLAN_BENEFIT[p.id]}</Text>
                      </View>
                      <Text style={[styles.planPrice, { color: t.textPrimary }]}>{euro(p.priceCents)}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={[styles.price, { color: t.textSecondary }]}>{euro(pickedPlan.priceCents)} im Monat</Text>
              <BlackPillButton
                label={available ? `${pickedPlan.name} abonnieren` : 'Bald verfügbar'}
                variant={available ? 'primary' : 'disabled'}
                onPress={() => void subscribe()}
                loading={busy}
                style={styles.cta}
              />
              {loadFailed ? (
                <Pressable accessibilityRole="button" onPress={() => void load()} hitSlop={8} style={styles.cancel}>
                  <Text style={[styles.cancelText, { color: t.textSecondary }]}>Erneut laden</Text>
                </Pressable>
              ) : null}

              <Text style={[styles.legal, { color: t.textTertiary }]}>
                Monatliches Abo mit automatischer Verlängerung. Du zahlst per Karte über Stripe und kannst jederzeit
                hier zum Monatsende kündigen. Das Abo beginnt sofort nach der Zahlung.
              </Text>
            </>
          )}

          <View style={styles.links}>
            <Text accessibilityRole="link" onPress={() => WebBrowser.openBrowserAsync(AGB_URL).catch(() => {})} style={[styles.link, { color: t.textSecondary }]}>
              AGB
            </Text>
            <Text accessibilityRole="link" onPress={() => WebBrowser.openBrowserAsync(DATENSCHUTZ_URL).catch(() => {})} style={[styles.link, { color: t.textSecondary }]}>
              Datenschutz
            </Text>
          </View>
        </View>
      </ScrollView>
    </>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  const t = useChatTokens();
  return (
    <View style={styles.summaryRow}>
      <Text style={[styles.summaryLabel, { color: t.textSecondary }]}>{label}</Text>
      <Text style={[styles.summaryValue, { color: t.textPrimary }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 18, gap: 16 },
  headerTitle: { fontFamily: chatFont.medium, fontSize: 17, letterSpacing: -0.2 },
  content: { paddingHorizontal: 24, alignItems: 'center' },
  avatar: { marginTop: 28 },
  loading: { marginTop: 48, marginBottom: 48 },
  title: { fontFamily: chatFont.semiBold, fontSize: 23, letterSpacing: -0.3, marginTop: 24, textAlign: 'center' },
  subtitle: { fontFamily: chatFont.regular, fontSize: 16, lineHeight: 21, textAlign: 'center', marginTop: 8 },
  plans: { alignSelf: 'stretch', marginTop: 24, gap: 10 },
  plan: { flexDirection: 'row', alignItems: 'center', borderRadius: 18, borderWidth: 2, paddingVertical: 14, paddingHorizontal: 16, gap: 12, minHeight: 68 },
  planText: { flex: 1, gap: 3 },
  planName: { fontFamily: chatFont.semiBold, fontSize: 17 },
  planBenefit: { fontFamily: chatFont.regular, fontSize: 14, lineHeight: 18 },
  planPrice: { fontFamily: chatFont.semiBold, fontSize: 17, fontVariant: ['tabular-nums'] },
  price: { fontFamily: chatFont.regular, fontSize: 16, marginTop: 28 },
  cta: { marginTop: 16 },
  summary: { alignSelf: 'stretch', borderRadius: 18, paddingVertical: 16, paddingHorizontal: 16, marginTop: 24, gap: 12 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  summaryLabel: { fontFamily: chatFont.regular, fontSize: 16 },
  summaryValue: { fontFamily: chatFont.medium, fontSize: 16, flexShrink: 1, textAlign: 'right' },
  notice: { fontFamily: chatFont.regular, fontSize: 14, lineHeight: 18 },
  cancel: { marginTop: 24, minHeight: 44, justifyContent: 'center' },
  cancelText: { fontFamily: chatFont.medium, fontSize: 17 },
  legal: { fontFamily: chatFont.regular, fontSize: 14, lineHeight: 18, textAlign: 'center', marginTop: 24 },
  links: { flexDirection: 'row', gap: 16, marginTop: 20 },
  link: { fontFamily: chatFont.regular, fontSize: 15 },
});
