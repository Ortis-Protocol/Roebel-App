// "Mitglied werden" on an organisation's profile. Shown only when the org takes members and the
// pilot flag lets this wallet in. Membership is separate from following and from the org team.
//
// The status needs a signed request. It is only fetched when that costs no prompt (thirdweb
// session, or a passkey session token); otherwise the last known status from this device is shown,
// so opening an org page never asks for a fingerprint.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { FormInput } from '@/components/org/OrgUI';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useActiveAccount } from 'thirdweb/react';
import { useTheme } from '@/context/ThemeContext';
import { useUser } from '@/context/UserContext';
import BottomDrawer from '@/components/BottomDrawer';
import { canSignSilently } from '@/lib/signed-request';
import { isOrgMembershipEnabled, isOrgSpaceEnabled } from '@/lib/supabase-app-settings';
import {
  fetchMembershipInfo, formatDuesAmount, joinOrg, leaveMembership, membershipStatus,
  type MembershipInfo, type MembershipStatus,
} from '@/lib/org-members';

type Props = { orgId: string; orgName: string; hidden?: boolean };

const cacheKey = (wallet: string, orgId: string) => `org-membership:${wallet.toLowerCase()}:${orgId}`;

export default function JoinOrgButton({ orgId, orgName, hidden }: Props) {
  const { colors } = useTheme();
  const router = useRouter();
  const { user } = useUser();
  const signer = useActiveAccount();
  const wallet = user?.wallet_address?.toLowerCase() ?? null;

  const [info, setInfo] = useState<MembershipInfo | null>(null);
  const [status, setStatus] = useState<MembershipStatus | null>(null);
  const [sheet, setSheet] = useState<'join' | 'menu' | null>(null);
  const [answers, setAnswers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [spaceOn, setSpaceOn] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void isOrgSpaceEnabled({ walletAddress: wallet }).then((on) => { if (!cancelled) setSpaceOn(on); });
    return () => { cancelled = true; };
  }, [wallet]);

  const remember = useCallback((next: MembershipStatus | null) => {
    setStatus(next);
    if (!wallet) return;
    const key = cacheKey(wallet, orgId);
    void (next ? AsyncStorage.setItem(key, next) : AsyncStorage.removeItem(key)).catch(() => undefined);
  }, [wallet, orgId]);

  useEffect(() => {
    if (hidden || !wallet) return;
    let cancelled = false;
    (async () => {
      if (!(await isOrgMembershipEnabled({ walletAddress: wallet }))) return;
      const i = await fetchMembershipInfo(orgId);
      if (cancelled || !i?.enabled) return;
      setInfo(i);
      const cached = (await AsyncStorage.getItem(cacheKey(wallet, orgId)).catch(() => null)) as MembershipStatus | null;
      if (!cancelled && cached) setStatus(cached);
      if (signer && (await canSignSilently(signer))) {
        const r = await membershipStatus(signer, orgId);
        if (!cancelled && r.ok) remember(r.data.status);
      }
    })();
    return () => { cancelled = true; };
  }, [hidden, wallet, orgId, signer, remember]);

  if (hidden || !info || !user) return null;
  const isMember = status === 'active';
  const isPending = status === 'pending';
  // Declined/removed people see the plain button; the server tells them to contact the org.
  const label = isMember ? 'Mitglied' : isPending ? 'Angefragt' : 'Mitglied werden';

  const openJoin = () => {
    setAnswers(info.questions.map(() => ''));
    setSheet('join');
  };

  const submit = async () => {
    if (!signer) return;
    if (info.questions.some((_, i) => !answers[i]?.trim())) {
      Alert.alert('Fast geschafft', 'Bitte beantworte alle Fragen.');
      return;
    }
    setBusy(true);
    const r = await joinOrg(signer, orgId, answers);
    setBusy(false);
    if (!r.ok) {
      if (r.code === 'ALREADY_MEMBER') remember('active');
      if (r.code === 'ALREADY_PENDING') remember('pending');
      setSheet(null);
      Alert.alert('Nicht möglich', r.message);
      return;
    }
    remember(r.data.status);
    setSheet(null);
    if (r.data.status === 'active') {
      router.push({ pathname: '/mitglied/[id]', params: { id: orgId } } as never);
    } else {
      Alert.alert('Anfrage gesendet', `${orgName} schaut sich deine Anfrage an. Du bekommst eine Nachricht, sobald sie entschieden ist.`);
    }
  };

  const leave = () => {
    if (!signer) return;
    setSheet(null);
    Alert.alert(
      isPending ? 'Anfrage zurückziehen?' : 'Mitgliedschaft beenden?',
      isPending ? undefined : `Du bist dann kein Mitglied von ${orgName} mehr.${info.dues?.amount_cents ? ' Ein Beitrag, den du über die App zahlst, endet mit dem bezahlten Zeitraum.' : ''}`,
      [
        { text: 'Abbrechen', style: 'cancel' },
        {
          text: isPending ? 'Zurückziehen' : 'Beenden',
          style: 'destructive',
          onPress: async () => {
            const r = await leaveMembership(signer, orgId);
            if (r.ok) remember(null);
            else Alert.alert('Nicht möglich', r.message);
          },
        },
      ],
    );
  };

  return (
    <>
      <Pressable
        onPress={() => (status === 'active' || status === 'pending' ? setSheet('menu') : openJoin())}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={[styles.pill, { borderColor: isMember || isPending ? colors.border : colors.primary }]}
      >
        <Text style={[styles.label, { color: isMember || isPending ? colors.textPrimary : colors.primary }]}>
          {isMember ? '✓ ' : ''}{label}
        </Text>
      </Pressable>

      <BottomDrawer visible={sheet === 'join'} onClose={() => setSheet(null)} keyboardAware>
        <View style={styles.sheet}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>Mitglied bei {orgName} werden</Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            {info.require_approval
              ? 'Die Organisation schaut sich deine Anfrage an und entscheidet dann.'
              : 'Du bist sofort Mitglied.'}
          </Text>
          {info.dues?.amount_cents ? (
            <Text style={[styles.body, { color: colors.textPrimary }]}>
              {`Mitgliedsbeitrag: ${formatDuesAmount(info.dues.amount_cents, info.dues.interval)}. Zahlen kannst du nach dem Beitritt, in der App oder direkt beim Verein.`}
            </Text>
          ) : null}
          {info.questions.map((q, i) => (
            <View key={i} style={styles.question}>
              <Text style={[styles.questionText, { color: colors.textPrimary }]}>{q}</Text>
              <FormInput
                value={answers[i] ?? ''}
                onChangeText={(t) => setAnswers((prev) => prev.map((a, j) => (j === i ? t : a)))}
                placeholder="Deine Antwort"
                placeholderTextColor={colors.textTertiary}
                maxLength={500}
                multiline
                style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
              />
            </View>
          ))}
          <Text style={[styles.note, { color: colors.textTertiary }]}>
            {orgName} sieht deinen Namen, dein Profilbild{info.questions.length ? ' und deine Antworten' : ''}. Öffentlich ist nur die Zahl der Mitglieder.
          </Text>
          <Pressable
            onPress={() => void submit()}
            disabled={busy}
            accessibilityRole="button"
            style={[styles.cta, { backgroundColor: colors.primary, opacity: busy ? 0.6 : 1 }]}
          >
            {busy
              ? <ActivityIndicator color={colors.onPrimary} />
              : <Text style={[styles.ctaText, { color: colors.onPrimary }]}>{info.require_approval ? 'Anfrage senden' : 'Beitreten'}</Text>}
          </Pressable>
        </View>
      </BottomDrawer>

      <BottomDrawer visible={sheet === 'menu'} onClose={() => setSheet(null)}>
        {isMember && spaceOn ? (
          <Pressable
            onPress={() => { setSheet(null); router.push({ pathname: '/mitgliederbereich/[id]', params: { id: orgId } } as never); }}
            accessibilityRole="button"
            style={styles.menuRow}
          >
            <Text style={[styles.menuText, { color: colors.textPrimary }]}>🔒 Mitgliederbereich</Text>
          </Pressable>
        ) : null}
        {isMember ? (
          <Pressable
            onPress={() => { setSheet(null); router.push({ pathname: '/mitglied/[id]', params: { id: orgId } } as never); }}
            accessibilityRole="button"
            style={styles.menuRow}
          >
            <Text style={[styles.menuText, { color: colors.textPrimary }]}>{info.dues?.amount_cents ? 'Mitgliedschaft & Beitrag' : 'Willkommensseite ansehen'}</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={leave} accessibilityRole="button" style={styles.menuRow}>
          <Text style={[styles.menuText, { color: colors.error }]}>
            {isPending ? 'Anfrage zurückziehen' : 'Mitgliedschaft beenden'}
          </Text>
        </Pressable>
        <Pressable onPress={() => setSheet(null)} accessibilityRole="button" style={styles.menuRow}>
          <Text style={[styles.menuText, { color: colors.textSecondary }]}>Abbrechen</Text>
        </Pressable>
      </BottomDrawer>
    </>
  );
}

const styles = StyleSheet.create({
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8, alignSelf: 'flex-start' },
  label: { fontSize: 14, fontFamily: 'MonaSans-SemiBold' },
  sheet: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 24, gap: 12 },
  title: { fontSize: 20, fontFamily: 'MonaSansSemiCondensed-Bold' },
  body: { fontSize: 15, lineHeight: 21, fontFamily: 'MonaSans-Regular' },
  question: { gap: 6 },
  questionText: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, minHeight: 44, fontSize: 15, fontFamily: 'MonaSans-Regular' },
  note: { fontSize: 13, lineHeight: 18, fontFamily: 'MonaSans-Regular' },
  cta: { borderRadius: 999, paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  ctaText: { fontSize: 16, fontFamily: 'MonaSans-SemiBold' },
  menuRow: { paddingHorizontal: 20, paddingVertical: 16 },
  menuText: { fontSize: 16, fontFamily: 'MonaSans-Medium' },
});
