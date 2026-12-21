// "Willkommen" after joining an organisation (or after the org accepted the request; the push opens
// this screen). Shows the org's welcome message and its next events, then leads back to the org.
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useActiveAccount } from 'thirdweb/react';
import { useTheme } from '@/context/ThemeContext';
import { fetchAccountById } from '@/lib/supabase-accounts';
import { fetchEventsByAccount } from '@/lib/supabase-posts';
import { openEvent } from '@/lib/navigation/openDetail';
import { canSignSilently } from '@/lib/signed-request';
import { membershipStatus } from '@/lib/org-members';
import ChevronLeftIcon from '@/assets/icons/chevron-left.svg';

const ILLUSTRATION = require('@/assets/illustration/membership-welcome.webp');
type EventRow = { id: string; title: string; date: string; time: string | null };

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

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    void fetchAccountById(id).then((a) => { if (!cancelled) setName(a?.name ?? null); });
    const today = new Date().toISOString().slice(0, 10);
    void fetchEventsByAccount(id, 3).then((rows) => {
      if (!cancelled) setEvents((rows as EventRow[]).filter((e) => e.date >= today).slice(0, 3));
    });
    void (async () => {
      if (!signer || !(await canSignSilently(signer))) return;
      const r = await membershipStatus(signer, id);
      if (!cancelled && r.ok) setWelcome(r.data.welcome_message);
    })();
    return () => { cancelled = true; };
  }, [id, signer]);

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
        <Pressable onPress={goToOrg} accessibilityRole="button" style={[styles.cta, { backgroundColor: colors.primary }]}>
          <Text style={[styles.ctaText, { color: colors.onPrimary }]}>Zur Organisation</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 16, paddingVertical: 12 },
  content: { paddingHorizontal: 24, paddingBottom: 32, alignItems: 'center' },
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
  ctaText: { fontSize: 16, fontFamily: 'MonaSans-SemiBold' },
});
