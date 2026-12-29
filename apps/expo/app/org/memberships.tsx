// Org owners/admins: membership requests, the member list and the "Mitglied werden" settings.
// Club members only; the org team (account_owners) stays on /org/manage. Opened from the team
// screen or a push (?org=<id>); without the param it uses the active org account.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { FormInput, ListSkeleton } from '@/components/org/OrgUI';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useActiveAccount } from 'thirdweb/react';
import { useTheme } from '@/context/ThemeContext';
import { useAccount } from '@/context/AccountContext';
import {
  decideMembership, listMemberships, personName, saveMembershipSettings,
  type MembershipAdminList, type MembershipPerson, type MembershipSettings,
} from '@/lib/org-members';
import { parseEuroInput } from '@/lib/org-fund';
import { isOrgSpaceEnabled } from '@/lib/supabase-app-settings';
import { prepareBatch } from '@/lib/credreg/api';
import { useCredentialsGate } from '@/lib/credreg/gate';
import { submittedMessage } from '@/lib/credreg/org';
import ChevronLeftIcon from '@/assets/icons/chevron-left.svg';

const EMPTY_ILLUSTRATION = require('@/assets/illustration/membership-requests.webp');
type Tab = 'requests' | 'members' | 'settings';
const MAX_QUESTIONS = 3;

const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }) : '';

export default function OrgMembershipsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { org } = useLocalSearchParams<{ org?: string }>();
  const { activeAccount } = useAccount();
  const signer = useActiveAccount();
  const orgId = org || (activeAccount?.account_type === 'organisation' ? activeAccount.id : undefined);

  const [data, setData] = useState<MembershipAdminList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>('requests');
  const [draft, setDraft] = useState<MembershipSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [deciding, setDeciding] = useState<string | null>(null);
  const [duesText, setDuesText] = useState('');
  const [spaceOn, setSpaceOn] = useState(false);
  useEffect(() => {
    if (signer?.address) void isOrgSpaceEnabled({ walletAddress: signer.address }).then(setSpaceOn);
  }, [signer?.address]);

  const load = useCallback(async () => {
    if (!signer || !orgId) return;
    const r = await listMemberships(signer, orgId);
    if (!r.ok) { setError(r.message); return; }
    setError(null);
    setData(r.data);
    setDraft((prev) => prev ?? r.data.settings);
    setDuesText((prev) => prev || (r.data.settings.dues_amount_cents ? String(r.data.settings.dues_amount_cents / 100).replace('.', ',') : ''));
    // A fresh org that does not take members yet starts on the settings.
    setTab((prev) => (prev === 'requests' && !r.data.settings.enabled && !r.data.requests.length ? 'settings' : prev));
  }, [signer, orgId]);

  useEffect(() => { void load(); }, [load]);

  // Back from confirming the Ausweise: the list has changed.
  const issued = useRef(false);
  useFocusEffect(useCallback(() => {
    if (!issued.current) return;
    issued.current = false;
    void load();
  }, [load]));

  const credentialsOn = useCredentialsGate();
  const [issuing, setIssuing] = useState(false);
  const wantCredential = (data?.members ?? []).filter((m) => m.credential === 'requested');

  /** One batch for everyone who asked: one confirmation, however many people. */
  const issueCredentials = async (typeId: string) => {
    if (!signer || !orgId || issuing) return;
    setIssuing(true);
    const r = await prepareBatch(signer, {
      accountId: orgId,
      typeId: typeId as `0x${string}`,
      recipients: wantCredential.map((m) => ({ kind: 'account', wallet: m.wallet, displayName: personName(m) })),
      source: 'people',
    });
    setIssuing(false);
    if (!r.ok) { Alert.alert('Nicht möglich', submittedMessage(r)); return; }
    issued.current = true;
    router.push({ pathname: '/org/credentials/approve/[id]', params: { id: r.data.actionId, org: orgId } } as never);
  };

  const refresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const decide = async (p: MembershipPerson, decision: 'approve' | 'decline' | 'remove') => {
    if (!signer || !orgId) return;
    setDeciding(p.wallet);
    const r = await decideMembership(signer, orgId, p.wallet, decision);
    setDeciding(null);
    if (!r.ok) Alert.alert('Nicht möglich', r.message);
    else if (r.data.credential_held) {
      Alert.alert('Der Ausweis gilt noch', `${personName(p)} ist kein Mitglied mehr, hat aber noch einen Mitgliedsausweis. Widerrufe ihn unter „Mitglieder & Ausweise“.`, [
        { text: 'Später', style: 'cancel' },
        { text: 'Zu den Ausweisen', onPress: () => router.push('/org/credentials' as never) },
      ]);
    }
    await load();
  };

  const confirmRemove = (p: MembershipPerson) =>
    Alert.alert(`${personName(p)} entfernen?`, 'Die Person ist dann kein Mitglied mehr und kann nicht selbst wieder beitreten.', [
      { text: 'Abbrechen', style: 'cancel' },
      { text: 'Entfernen', style: 'destructive', onPress: () => void decide(p, 'remove') },
    ]);

  const save = async () => {
    if (!signer || !orgId || !draft) return;
    const duesCents = duesText.trim() ? parseEuroInput(duesText) : null;
    if (draft.dues_enabled && !duesCents) { Alert.alert('Beitrag fehlt', 'Bitte gib die Höhe des Beitrags an, z. B. 24 oder 2,50.'); return; }
    setSaving(true);
    const r = await saveMembershipSettings(signer, orgId, { ...draft, dues_amount_cents: duesCents });
    setSaving(false);
    if (!r.ok) { Alert.alert('Nicht gespeichert', r.message); return; }
    setDraft(r.data.settings);
    Alert.alert('Gespeichert', r.data.settings.enabled ? 'Menschen können jetzt Mitglied werden.' : 'Die Aufnahme ist ausgeschaltet.');
    await load();
  };

  const tabs: { key: Tab; label: string }[] = [
    { key: 'requests', label: `Anfragen${data?.requests.length ? ` (${data.requests.length})` : ''}` },
    { key: 'members', label: `Mitglieder${data ? ` (${data.members.length})` : ''}` },
    { key: 'settings', label: 'Einstellungen' },
  ];

  const personRow = (p: MembershipPerson, actions: React.ReactNode) => (
    <View key={p.wallet} style={[styles.person, { borderBottomColor: colors.border }]}>
      <View style={styles.personHead}>
        {p.avatar_url
          ? <Image source={{ uri: p.avatar_url }} style={styles.avatar} />
          : <View style={[styles.avatar, { backgroundColor: colors.surface }]} />}
        <View style={styles.personText}>
          <Text style={[styles.personName, { color: colors.textPrimary }]} numberOfLines={1}>{personName(p)}</Text>
          <Text style={[styles.personMeta, { color: colors.textSecondary }]}>
            {p.status === 'pending' ? `Angefragt am ${formatDate(p.created_at)}` : `Mitglied seit ${formatDate(p.decided_at ?? p.created_at)}`}
          </Text>
          {p.dues ? (
            <Text style={[styles.personMeta, { color: p.dues.standing === 'past_due' ? colors.error : colors.textSecondary }]}>
              {p.dues.standing === 'paid'
                ? `Beitrag bezahlt bis ${formatDate(p.dues.paid_until)}${p.dues.cancel_at_period_end ? ' (gekündigt)' : ''}`
                : p.dues.standing === 'past_due' ? 'Beitrag: Abbuchung fehlgeschlagen' : 'Beitrag nicht über die App'}
            </Text>
          ) : null}
        </View>
        {deciding === p.wallet ? <ActivityIndicator color={colors.primary} /> : null}
      </View>
      {p.answers.map((a, i) => (
        <View key={i} style={styles.answer}>
          <Text style={[styles.answerQ, { color: colors.textSecondary }]}>{a.q}</Text>
          <Text style={[styles.answerA, { color: colors.textPrimary }]}>{a.a}</Text>
        </View>
      ))}
      {actions}
    </View>
  );

  const content = () => {
    if (!orgId) return <Text style={[styles.noOrg, { color: colors.textSecondary }]}>Wechsle zuerst zu deiner Organisation (Profil → Account wechseln).</Text>;
    if (error) return <Text style={[styles.empty, { color: colors.error }]}>{error}</Text>;
    if (!data || !draft) return <ListSkeleton rows={6} />;

    if (tab === 'requests') {
      if (!data.requests.length) {
        return (
          <View style={styles.emptyState}>
            <Image source={EMPTY_ILLUSTRATION} style={styles.emptyImage} contentFit="contain" />
            <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>Keine offenen Anfragen</Text>
            <Text style={[styles.empty, { color: colors.textSecondary }]}>
              {data.settings.enabled
                ? data.settings.require_approval
                  ? 'Neue Anfragen erscheinen hier. Du bekommst eine Nachricht, sobald jemand anfragt.'
                  : 'Neue Mitglieder treten sofort bei, ohne Anfrage.'
                : 'Schalte die Aufnahme in den Einstellungen ein, dann können Menschen Mitglied werden.'}
            </Text>
          </View>
        );
      }
      return data.requests.map((p) =>
        personRow(p, (
          <View style={styles.actions}>
            <Pressable onPress={() => void decide(p, 'decline')} disabled={!!deciding} accessibilityRole="button"
              style={[styles.secondaryBtn, { borderColor: colors.border }]}>
              <Text style={[styles.secondaryText, { color: colors.textPrimary }]}>Ablehnen</Text>
            </Pressable>
            <Pressable onPress={() => void decide(p, 'approve')} disabled={!!deciding} accessibilityRole="button"
              style={[styles.primaryBtn, { backgroundColor: colors.primary }]}>
              <Text style={[styles.primaryText, { color: colors.onPrimary }]}>Annehmen</Text>
            </Pressable>
          </View>
        )),
      );
    }

    if (tab === 'members') {
      if (!data.members.length) return <Text style={[styles.empty, { color: colors.textSecondary }]}>Noch keine Mitglieder.</Text>;
      return (
        <>
          <Text style={[styles.hint, { color: colors.textTertiary }]}>
            Nur Inhaber und Admins sehen diese Liste. Öffentlich ist nur die Zahl der Mitglieder.
          </Text>
          {data.settings.dues_enabled ? (
            <Text style={[styles.hint, { color: colors.textSecondary }]}>
              {`${data.members.filter((m) => m.dues?.standing === 'paid').length} von ${data.members.length} zahlen ihren Beitrag über die App. Barzahlungen tragt ihr in der Kasse ein.`}
            </Text>
          ) : null}
          {credentialsOn && wantCredential.length && data.credential_types?.length ? (
            <View style={[styles.credentialCard, { backgroundColor: colors.surface }]}>
              <Text style={[styles.switchTitle, { color: colors.textPrimary }]}>
                {wantCredential.length === 1 ? '1 Mitglied möchte einen Ausweis' : `${wantCredential.length} Mitglieder möchten einen Ausweis`}
              </Text>
              <Text style={[styles.switchSub, { color: colors.textSecondary }]}>
                Du bestätigst einmal für alle. Jedes Mitglied nimmt seinen Ausweis selbst an und entscheidet, ob er öffentlich ist.
              </Text>
              {data.credential_types.map((t) => (
                <Pressable key={t.typeId} onPress={() => void issueCredentials(t.typeId)} disabled={issuing} accessibilityRole="button"
                  style={[styles.credentialBtn, { backgroundColor: colors.primary, opacity: issuing ? 0.6 : 1 }]}>
                  <Text style={[styles.primaryText, { color: colors.onPrimary }]}>
                    {data.credential_types!.length > 1 ? `„${t.name}“ ausstellen` : 'Ausweise ausstellen'}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {data.members.map((p) =>
            personRow(p, (
              <Pressable onPress={() => confirmRemove(p)} accessibilityRole="button" style={styles.removeLink}>
                <Text style={[styles.removeText, { color: colors.error }]}>Entfernen</Text>
              </Pressable>
            )),
          )}
        </>
      );
    }

    const setQ = (i: number, text: string) =>
      setDraft((d) => d && { ...d, questions: Array.from({ length: MAX_QUESTIONS }, (_, j) => (j === i ? text : d.questions[j] ?? '')) });
    return (
      <View style={styles.settings}>
        <View style={[styles.switchRow, { borderBottomColor: colors.border }]}>
          <View style={styles.switchText}>
            <Text style={[styles.switchTitle, { color: colors.textPrimary }]}>Mitglieder aufnehmen</Text>
            <Text style={[styles.switchSub, { color: colors.textSecondary }]}>Zeigt „Mitglied werden“ auf eurem Profil.</Text>
          </View>
          <Switch value={draft.enabled} onValueChange={(v) => setDraft({ ...draft, enabled: v })} trackColor={{ true: colors.primary, false: colors.switchTrackOff }} />
        </View>
        <View style={[styles.switchRow, { borderBottomColor: colors.border }]}>
          <View style={styles.switchText}>
            <Text style={[styles.switchTitle, { color: colors.textPrimary }]}>Anfragen prüfen</Text>
            <Text style={[styles.switchSub, { color: colors.textSecondary }]}>Ihr entscheidet über jede Anfrage. Aus: Menschen treten sofort bei.</Text>
          </View>
          <Switch value={draft.require_approval} onValueChange={(v) => setDraft({ ...draft, require_approval: v })} trackColor={{ true: colors.primary, false: colors.switchTrackOff }} />
        </View>

        <Text style={[styles.fieldTitle, { color: colors.textPrimary }]}>Fragen an neue Mitglieder</Text>
        <Text style={[styles.switchSub, { color: colors.textSecondary }]}>
          Bis zu 3 Fragen, z. B. „Warum möchtest du mitmachen?“. Fragt nicht nach Gesundheit, Religion, Politik oder anderen sensiblen Daten.
        </Text>
        {Array.from({ length: MAX_QUESTIONS }, (_, i) => (
          <FormInput
            key={i}
            value={draft.questions[i] ?? ''}
            onChangeText={(t) => setQ(i, t)}
            placeholder={`Frage ${i + 1} (optional)`}
            placeholderTextColor={colors.textTertiary}
            maxLength={140}
            style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
          />
        ))}

        <Text style={[styles.fieldTitle, { color: colors.textPrimary }]}>Willkommensnachricht</Text>
        <FormInput
          value={draft.welcome_message ?? ''}
          onChangeText={(t) => setDraft({ ...draft, welcome_message: t })}
          placeholder="Schön, dass du dabei bist! Training ist dienstags um 18 Uhr …"
          placeholderTextColor={colors.textTertiary}
          maxLength={1000}
          multiline
          style={[styles.input, styles.multiline, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
        />

        {data.dues_available ? (
          <>
            <View style={[styles.switchRow, { borderBottomColor: colors.border, marginTop: 12 }]}>
              <View style={styles.switchText}>
                <Text style={[styles.switchTitle, { color: colors.textPrimary }]}>Mitgliedsbeitrag</Text>
                <Text style={[styles.switchSub, { color: colors.textSecondary }]}>
                  {data.payments_ready
                    ? 'Mitglieder zahlen per Karte oder Lastschrift, das Geld geht direkt auf euer Konto. Gebühr: 2 % + 0,10 € pro Zahlung, dazu die Stripe-Gebühr.'
                    : 'Richtet zuerst Zahlungen für eure Organisation ein (Einstellungen → Zahlungen), dann könnt ihr Beiträge annehmen.'}
                </Text>
              </View>
              <Switch value={draft.dues_enabled} disabled={!data.payments_ready && !draft.dues_enabled}
                onValueChange={(v) => setDraft({ ...draft, dues_enabled: v })} trackColor={{ true: colors.primary, false: colors.switchTrackOff }} />
            </View>
            {draft.dues_enabled ? (
              <>
                <View style={styles.duesRow}>
                  <FormInput
                    value={duesText}
                    onChangeText={setDuesText}
                    placeholder="24"
                    placeholderTextColor={colors.textTertiary}
                    keyboardType="decimal-pad"
                    maxLength={8}
                    accessibilityLabel="Beitrag in Euro"
                    style={[styles.input, styles.duesInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
                  />
                  <Text style={[styles.switchTitle, { color: colors.textPrimary }]}>€</Text>
                  {(['month', 'year'] as const).map((iv) => (
                    <Pressable key={iv} onPress={() => setDraft({ ...draft, dues_interval: iv })} accessibilityRole="radio"
                      accessibilityState={{ selected: draft.dues_interval === iv }}
                      style={[styles.tab, { backgroundColor: draft.dues_interval === iv ? colors.textPrimary : colors.surface }]}>
                      <Text style={[styles.tabText, { color: draft.dues_interval === iv ? colors.background : colors.textPrimary }]}>
                        {iv === 'month' ? 'Monatlich' : 'Jährlich'}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={[styles.switchSub, { color: colors.textSecondary }]}>
                  Gilt für neue Zahlungen. Wer schon zahlt, behält seinen Betrag. Der Beitrag steht öffentlich bei „Mitglied werden“.
                </Text>
              </>
            ) : null}
          </>
        ) : null}

        <Pressable onPress={() => void save()} disabled={saving} accessibilityRole="button"
          style={[styles.saveBtn, { backgroundColor: colors.primary, opacity: saving ? 0.6 : 1 }]}>
          {saving ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={[styles.primaryText, { color: colors.onPrimary }]}>Speichern</Text>}
        </Pressable>
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} hitSlop={8} accessibilityRole="button" accessibilityLabel="Zurück" style={styles.back}>
          <ChevronLeftIcon width={24} height={24} color={colors.textPrimary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Mitgliedschaften</Text>
        {spaceOn && orgId ? (
          <Pressable onPress={() => router.push({ pathname: '/mitgliederbereich/[id]', params: { id: orgId } } as never)}
            hitSlop={8} accessibilityRole="button" accessibilityLabel="Mitgliederbereich öffnen" style={styles.headerLinkWrap}>
            <Text style={[styles.headerLink, { color: colors.textPrimary }]}>Bereich</Text>
          </Pressable>
        ) : <View style={styles.back} />}
      </View>
      <View style={styles.tabs}>
        {tabs.map((t) => (
          <Pressable key={t.key} onPress={() => setTab(t.key)} accessibilityRole="tab" accessibilityState={{ selected: tab === t.key }}
            style={[styles.tab, { backgroundColor: tab === t.key ? colors.textPrimary : colors.surface }]}>
            <Text style={[styles.tabText, { color: tab === t.key ? colors.background : colors.textPrimary }]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>
      <ScrollView
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} />}
      >
        {content()}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  noOrg: { fontSize: 15, lineHeight: 21, textAlign: 'center', marginTop: 40, fontFamily: 'MonaSans-Regular' },
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  back: { width: 40 },
  headerLink: { fontSize: 15, textAlign: 'right', fontFamily: 'MonaSans-SemiBold' },
  headerLinkWrap: { minWidth: 40 },
  headerTitle: { fontSize: 18, fontFamily: 'MonaSansSemiCondensed-Bold' },
  tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  tab: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  tabText: { fontSize: 14, fontFamily: 'MonaSans-SemiBold' },
  list: { paddingHorizontal: 16, paddingBottom: 40 },
  loader: { marginTop: 40 },
  hint: { fontSize: 13, marginBottom: 4, fontFamily: 'MonaSans-Regular' },
  person: { paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, gap: 10 },
  personHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  personText: { flex: 1 },
  personName: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  personMeta: { fontSize: 13, fontFamily: 'MonaSans-Regular' },
  answer: { gap: 2, paddingLeft: 56 },
  answerQ: { fontSize: 13, fontFamily: 'MonaSans-Medium' },
  answerA: { fontSize: 15, lineHeight: 21, fontFamily: 'MonaSans-Regular' },
  actions: { flexDirection: 'row', gap: 8, paddingLeft: 56 },
  primaryBtn: { flex: 1, borderRadius: 999, paddingVertical: 10, alignItems: 'center' },
  primaryText: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  secondaryBtn: { flex: 1, borderRadius: 999, paddingVertical: 10, alignItems: 'center', borderWidth: 1 },
  secondaryText: { fontSize: 15, fontFamily: 'MonaSans-SemiBold' },
  removeLink: { paddingLeft: 56 },
  removeText: { fontSize: 14, fontFamily: 'MonaSans-Medium' },
  emptyState: { alignItems: 'center', paddingTop: 24, paddingHorizontal: 16 },
  emptyImage: { width: 180, height: 180, marginBottom: 16 },
  emptyTitle: { fontSize: 18, marginBottom: 6, fontFamily: 'MonaSansSemiCondensed-Bold' },
  empty: { fontSize: 15, lineHeight: 21, textAlign: 'center', fontFamily: 'MonaSans-Regular' },
  settings: { gap: 10 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  switchText: { flex: 1, gap: 2 },
  switchTitle: { fontSize: 16, fontFamily: 'MonaSans-SemiBold' },
  switchSub: { fontSize: 13, lineHeight: 18, fontFamily: 'MonaSans-Regular' },
  fieldTitle: { fontSize: 16, marginTop: 12, fontFamily: 'MonaSans-SemiBold' },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, fontFamily: 'MonaSans-Regular' },
  duesRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  duesInput: { width: 90 },
  multiline: { minHeight: 96, textAlignVertical: 'top' },
  credentialCard: { borderRadius: 16, padding: 16, gap: 8, marginVertical: 8 },
  credentialBtn: { borderRadius: 999, paddingVertical: 12, alignItems: 'center', marginTop: 4 },
  saveBtn: { borderRadius: 999, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
});
