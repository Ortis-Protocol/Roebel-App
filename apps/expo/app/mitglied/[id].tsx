// "Willkommen" after joining an organisation (or after the org accepted the request; the push opens
// this screen). Shows the org's welcome message, the member's dues and the next events, then leads
// back to the org. Stripe Checkout for the dues returns here (?beitrag=danke|offen|abgebrochen).
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useActiveAccount } from 'thirdweb/react';
import { useTheme } from '@/context/ThemeContext';
import { fetchAccountById } from '@/lib/supabase-accounts';
import { fetchEventsByAccount } from '@/lib/supabase-posts';
import { openEvent } from '@/lib/navigation/openDetail';
import { canSignSilently } from '@/lib/signed-request';
import { isOrgChatEnabled, isOrgSpaceEnabled } from '@/lib/supabase-app-settings';
import {
  cancelDues, formatDuesAmount, membershipStatus, openDuesCheckout, requestMemberCredential, startDues,
  type MemberCredential, type OwnDues,
} from '@/lib/org-members';
import { useCredentialsGate } from '@/lib/credreg/gate';
import ChevronLeftIcon from '@/assets/icons/chevron-left.svg';
import { GroupChatStack, useOrgChatFaces } from '@/components/org/GroupChatStack';

const ILLUSTRATION = require('@/assets/illustration/membership-welcome.webp');
type EventRow = { id: string; title: string; date: string; time: string | null };

function formatDate(iso: string | null | undefined): string {
  return iso ? new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
}

function formatWhen(e: EventRow): string {
  const d = new Date(`${e.date}T00:00:00`);
  const day = d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long' });
  return e.time ? `${day} · ${e.time.slice(0, 5)} Uhr` : day;
}

export default function MembershipWelcomeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const signer = useActiveAccount();
  const [name, setName] = useState<string | null>(null);
  const [welcome, setWelcome] = useState<string | null>(null);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [dues, setDues] = useState<OwnDues | null>(null);
  const [paying, setPaying] = useState(false);
  const [isActive, setIsActive] = useState(false);
  const [spaceOn, setSpaceOn] = useState(false);
  const [chatOn, setChatOn] = useState(false);
  const chatFaces = useOrgChatFaces(id, isActive && chatOn);
  const [credential, setCredential] = useState<MemberCredential | null>(null);
  const [asking, setAsking] = useState(false);
  const credentialsOn = useCredentialsGate();

  // Silent reads only: a screen that opens should never ask for Face ID.
  const loadStatus = useCallback(async () => {
    if (!id || !signer || !(await canSignSilently(signer))) return;
    const r = await membershipStatus(signer, id);
    if (r.ok) { setWelcome(r.data.welcome_message); setDues(r.data.dues); setCredential(r.data.credential ?? null); setIsActive(r.data.status === 'active'); }
    if (r.ok && r.data.status === 'active') {
      const [space, chat] = await Promise.all([
        isOrgSpaceEnabled({ walletAddress: signer.address }),
        isOrgChatEnabled({ walletAddress: signer.address }),
      ]);
      setSpaceOn(space);
      setChatOn(chat);
    }
  }, [id, signer]);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    void fetchAccountById(id).then((a) => { if (!cancelled) setName(a?.name ?? null); });
    const today = new Date().toISOString().slice(0, 10);
    void fetchEventsByAccount(id, 3).then((rows) => {
      if (!cancelled) setEvents((rows as EventRow[]).filter((e) => e.date >= today).slice(0, 3));
    });
    return () => { cancelled = true; };
  }, [id]);

  // On focus, so the Ausweis card is right after accepting the invitation.
  useFocusEffect(useCallback(() => { void loadStatus(); }, [loadStatus]));

  const pay = async () => {
    if (!signer || !id) return;
    setPaying(true);
    const r = await startDues(signer, id);
    if (!r.ok) { setPaying(false); Alert.alert('Nicht möglich', r.message); return; }
    const result = await openDuesCheckout(r.data.url);
    await loadStatus();
    setPaying(false);
    if (result === 'paid') Alert.alert('Danke!', 'Dein Mitgliedsbeitrag ist eingerichtet.');
    else if (result === 'pending') Alert.alert('Zahlung wird geprüft', 'Bei Lastschrift kann das ein paar Tage dauern. Wir zeigen es hier, sobald es durch ist.');
  };

  const askCredential = async (want: boolean) => {
    if (!signer || !id || asking) return;
    setAsking(true);
    const r = await requestMemberCredential(signer, id, want);
    setAsking(false);
    if (!r.ok) { Alert.alert('Nicht möglich', r.message); return; }
    setCredential(r.data.credential);
  };

  const confirmCancel = () => {
    if (!signer || !id || !dues) return;
    const until = dues.paid_until ? formatDate(dues.paid_until) : null;
    Alert.alert('Beitrag kündigen?', until
      ? `Bezahlt ist bis ${until}. Danach wird nichts mehr abgebucht. Mitglied bleibst du, bis du austrittst.`
      : 'Danach wird nichts mehr abgebucht. Mitglied bleibst du, bis du austrittst.', [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Kündigen', style: 'destructive', onPress: async () => {
          const r = await cancelDues(signer, id);
          if (!r.ok) { Alert.alert('Nicht möglich', r.message); return; }
          await loadStatus();
        },
      },
    ]);
  };

  const duesOpen = !!dues && (dues.standing ?? 'open') === 'open';

  const goToOrg = () => router.replace({ pathname: '/account/[id]', params: { id } } as never);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={8} accessibilityRole="button" accessibilityLabel="Zurück">
          <ChevronLeftIcon width={24} height={24} color={colors.textPrimary} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Image source={ILLUSTRATION} style={styles.illustration} contentFit="contain" accessibilityIgnoresInvertColors />
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {name ? `Willkommen bei ${name}!` : 'Willkommen!'}
        </Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>Du bist jetzt Mitglied.</Text>

        {welcome ? (
          <View style={[styles.card, { backgroundColor: colors.surface }]}>
            <Text style={[styles.cardLabel, { color: colors.textTertiary }]}>Nachricht von {name ?? 'der Organisation'}</Text>
            <Text style={[styles.cardBody, { color: colors.textPrimary }]}>{welcome}</Text>
          </View>
        ) : null}

        {isActive && spaceOn ? (
          <Pressable
            onPress={() => router.push({ pathname: '/mitgliederbereich/[id]', params: { id } } as never)}
            accessibilityRole="button"
            style={[styles.card, { backgroundColor: colors.surface }]}
          >
            <Text style={[styles.cardLabel, { color: colors.textTertiary }]}>🔒 Nur für Mitglieder</Text>
            <Text style={[styles.duesAmount, { color: colors.textPrimary }]}>Mitgliederbereich</Text>
            <Text style={[styles.cardBody, { color: colors.textSecondary }]}>Pinnwand und Termine, die nur Mitglieder sehen.</Text>
          </Pressable>
        ) : null}

        {isActive && chatOn ? (
          <Pressable
            onPress={() => router.push({ pathname: '/event/[id]/chat', params: { id: `org-${id}` } } as never)}
            accessibilityRole="button"
            style={[styles.card, { backgroundColor: colors.surface }]}
          >
            <View style={styles.chatStack}>
              <GroupChatStack faces={chatFaces.faces} total={chatFaces.total} loading={chatFaces.loading} size={36} />
            </View>
            <Text style={[styles.cardLabel, { color: colors.textTertiary }]}>🔒 Nur für Mitglieder</Text>
            <Text style={[styles.duesAmount, { color: colors.textPrimary }]}>Gruppenchat</Text>
            <Text style={[styles.cardBody, { color: colors.textSecondary }]}>Schreib mit allen Mitgliedern und dem Team.</Text>
          </Pressable>
        ) : null}

        {dues ? (
          <View style={[styles.card, { backgroundColor: colors.surface }]}>
            <Text style={[styles.cardLabel, { color: colors.textTertiary }]}>Mitgliedsbeitrag</Text>
            <Text style={[styles.duesAmount, { color: colors.textPrimary }]}>
              {formatDuesAmount(dues.amount_cents ?? null, dues.interval)}
            </Text>
            {dues.standing === 'paid' ? (
              <>
                <Text style={[styles.cardBody, { color: colors.textSecondary }]}>
                  {dues.cancel_at_period_end
                    ? `Bezahlt bis ${formatDate(dues.paid_until)}. Danach endet die Zahlung.`
                    : `Bezahlt bis ${formatDate(dues.paid_until)}. Verlängert sich automatisch.`}
                </Text>
                {!dues.cancel_at_period_end ? (
                  <Pressable onPress={confirmCancel} accessibilityRole="button" hitSlop={6}>
                    <Text style={[styles.link, { color: colors.textSecondary }]}>Beitrag kündigen</Text>
                  </Pressable>
                ) : null}
              </>
            ) : dues.standing === 'past_due' ? (
              <Text style={[styles.cardBody, { color: colors.error }]}>
                Die letzte Abbuchung hat nicht geklappt. Stripe versucht es erneut. Prüfe deine Zahlungsart in der E-Mail von Stripe.
              </Text>
            ) : (
              <Text style={[styles.cardBody, { color: colors.textSecondary }]}>
                Zahle bequem per Karte oder Lastschrift. Kündbar jederzeit zum Ende des Zeitraums. Schon bar bezahlt? Dann musst du hier nichts tun.
              </Text>
            )}
          </View>
        ) : null}

        {isActive && credentialsOn && credential ? (
          <View style={[styles.card, { backgroundColor: colors.surface }]}>
            <Text style={[styles.cardLabel, { color: colors.textTertiary }]}>Mitgliedsausweis</Text>
            <Text style={[styles.cardBody, { color: colors.textSecondary }]}>
              {credential.state === 'held'
                ? 'Du hast einen gültigen Mitgliedsausweis.'
                : credential.state === 'offered'
                  ? 'Dein Ausweis ist ausgestellt. Du musst ihn nur noch annehmen.'
                  : credential.state === 'requested'
                    ? `Angefragt. ${name ?? 'Die Organisation'} stellt ihn aus, dann bekommst du eine Nachricht.`
                    : `Damit kannst du zeigen, dass du Mitglied bist, ohne dass jemand bei ${name ?? 'der Organisation'} nachfragen muss. Beim Annehmen entscheidest du, ob er privat bleibt oder öffentlich ist. Öffentlich bleibt im Verlauf für immer sichtbar.`}
            </Text>
            {credential.state === 'held' || credential.state === 'offered' ? (
              <Pressable onPress={() => router.push('/credentials' as never)} accessibilityRole="button" hitSlop={6}>
                <Text style={[styles.link, { color: colors.primary }]}>{credential.state === 'held' ? 'Ansehen' : 'Ausweis annehmen'}</Text>
              </Pressable>
            ) : (
              <Pressable onPress={() => void askCredential(credential.state === 'none')} disabled={asking}
                accessibilityRole="button" accessibilityState={{ busy: asking }} hitSlop={6} style={{ opacity: asking ? 0.5 : 1 }}>
                <Text style={[styles.link, { color: credential.state === 'none' ? colors.primary : colors.textSecondary }]}>
                  {credential.state === 'none' ? 'Ausweis anfragen' : 'Anfrage zurücknehmen'}
                </Text>
              </Pressable>
            )}
          </View>
        ) : null}

        {events.length ? (
          <View style={styles.events}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Nächste Termine</Text>
            {events.map((e) => (
              <Pressable
                key={e.id}
                onPress={() => openEvent(e)}
                accessibilityRole="button"
                style={[styles.eventRow, { borderBottomColor: colors.border }]}
              >
                <Text style={[styles.eventTitle, { color: colors.textPrimary }]} numberOfLines={1}>{e.title}</Text>
                <Text style={[styles.eventWhen, { color: colors.textSecondary }]}>{formatWhen(e)}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </ScrollView>
      <View style={styles.footer}>
        {duesOpen ? (
          <>
            <Pressable onPress={() => void pay()} disabled={paying} accessibilityRole="button"
              style={[styles.cta, { backgroundColor: colors.primary, opacity: paying ? 0.6 : 1 }]}>
              {paying ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={[styles.ctaText, { color: colors.onPrimary }]}>Beitrag zahlen</Text>}
            </Pressable>
            <Pressable onPress={goToOrg} accessibilityRole="button" style={styles.secondaryCta}>
              <Text style={[styles.ctaText, { color: colors.textPrimary }]}>Zur Organisation</Text>
            </Pressable>
          </>
        ) : (
          <Pressable onPress={goToOrg} accessibilityRole="button" style={[styles.cta, { backgroundColor: colors.primary }]}>
            <Text style={[styles.ctaText, { color: colors.onPrimary }]}>Zur Organisation</Text>
          </Pressable>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 16, paddingVertical: 12 },
  content: { paddingHorizontal: 24, paddingBottom: 32, alignItems: 'center' },
  chatStack: { marginBottom: 10 },
  illustration: { width: 220, height: 220, marginTop: 8, marginBottom: 16 },
  title: { fontSize: 26, lineHeight: 30, textAlign: 'center', fontFamily: 'MonaSansSemiCondensed-Bold' },
  subtitle: { fontSize: 16, marginTop: 6, textAlign: 'center', fontFamily: 'MonaSans-Regular' },
  card: { alignSelf: 'stretch', borderRadius: 16, padding: 16, marginTop: 24, gap: 6 },
  cardLabel: { fontSize: 13, fontFamily: 'MonaSans-Medium' },
  cardBody: { fontSize: 15, lineHeight: 22, fontFamily: 'MonaSans-Regular' },
  events: { alignSelf: 'stretch', marginTop: 28 },
  sectionTitle: { fontSize: 18, marginBottom: 4, fontFamily: 'MonaSansSemiCondensed-Bold' },
  eventRow: { paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, gap: 2 },
  eventTitle: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  eventWhen: { fontSize: 13, fontFamily: 'MonaSans-Regular' },
  footer: { paddingHorizontal: 24, paddingBottom: 16 },
  cta: { borderRadius: 999, paddingVertical: 14, alignItems: 'center' },
  secondaryCta: { borderRadius: 999, paddingVertical: 12, alignItems: 'center', marginTop: 4 },
  duesAmount: { fontSize: 20, fontFamily: 'MonaSansSemiCondensed-Bold' },
  link: { fontSize: 14, marginTop: 4, textDecorationLine: 'underline', fontFamily: 'MonaSans-Medium' },
  ctaText: { fontSize: 16, fontFamily: 'MonaSans-SemiBold' },
});
