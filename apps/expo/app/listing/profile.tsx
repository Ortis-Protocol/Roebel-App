// "Öffentliches Profil": the owner edits a claimed entry and decides, field by field, what goes on the
// public record (OSP-19 section 5). Nothing is ticked beforehand.
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useActiveAccount } from 'thirdweb/react';
import { useTheme } from '@/context/ThemeContext';
import { useAccount } from '@/context/AccountContext';
import { useSnackbar } from '@/context/SnackbarContext';
import { fontFamily } from '@/constants/theme';
import { FormInput, ListSkeleton } from '@/components/org/OrgUI';
import { Body, Heading, ListingScreen, PrimaryAction, TextAction } from '@/components/place/ListingScreen';
import {
  availableFields, getOwnedListing, publishedFields, releaseListing, saveOwnedListing, PUBLIC_FIELD_LABELS,
  type ListingProfile, type OwnedListing, type PublicField,
} from '@/lib/listings';
import type { OpeningHours } from '@/lib/types';

type Day = 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';
const DAYS: { key: Day; label: string }[] = [
  { key: 'monday', label: 'Montag' }, { key: 'tuesday', label: 'Dienstag' }, { key: 'wednesday', label: 'Mittwoch' },
  { key: 'thursday', label: 'Donnerstag' }, { key: 'friday', label: 'Freitag' }, { key: 'saturday', label: 'Samstag' },
  { key: 'sunday', label: 'Sonntag' },
];

export default function ListingProfileScreen() {
  const { account: accountId } = useLocalSearchParams<{ account: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const { showSnackbar } = useSnackbar();
  const { refreshAccounts, ownedAccounts, switchAccount } = useAccount();
  const signer = useActiveAccount();
  const address = signer?.address;

  const [listing, setListing] = useState<OwnedListing | null>(null);
  const [form, setForm] = useState<ListingProfile | null>(null);
  const [ticked, setTicked] = useState<PublicField[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = (l: OwnedListing) => {
    setError(null);
    setListing(l);
    setForm(l.profile);
    setTicked(publishedFields(l.public_profile));
  };

  const load = useCallback(async () => {
    if (!signer || !accountId) return;
    const r = await getOwnedListing(signer, accountId);
    if (r.ok) apply(r.data);
    else setError(r.message);
  }, [address, accountId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void load();
  }, [load]);

  const set = (patch: Partial<ListingProfile>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const setDay = (day: Day, patch: Partial<{ open: string; close: string; closed: boolean }>) =>
    setForm((f) => {
      if (!f) return f;
      const current = f.opening_hours?.[day] ?? { open: '', close: '', closed: true };
      return { ...f, opening_hours: { ...(f.opening_hours ?? {}), [day]: { ...current, ...patch } } as OpeningHours };
    });

  const isPublic = !!listing?.public_profile;
  const available = form && listing ? availableFields(form, listing.has_images) : [];
  const selected = ticked.filter((f) => available.includes(f));

  const save = async (publish: PublicField[] | false | null, message: string) => {
    if (!signer || !form || !accountId || busy) return;
    setBusy(true);
    const r = await saveOwnedListing(signer, accountId, form, publish);
    setBusy(false);
    if (!r.ok) {
      Alert.alert('Nicht gespeichert', r.message);
      return;
    }
    apply(r.data);
    void refreshAccounts();
    showSnackbar({ message, duration: 4000 });
  };

  const publish = () =>
    Alert.alert(
      isPublic ? 'Öffentliches Profil aktualisieren?' : 'Öffentlich machen?',
      `Öffentlich werden: ${['Name', 'Art des Betriebs', 'Ort', ...selected.map((f) => PUBLIC_FIELD_LABELS[f])].join(', ')}.\n\nAndere Apps können das lesen und kopieren. Du kannst es zurücknehmen, Kopien bei anderen können aber bleiben.`,
      [
        { text: 'Abbrechen', style: 'cancel' },
        { text: isPublic ? 'Aktualisieren' : 'Öffentlich machen', onPress: () => void save(selected, 'Gespeichert. In wenigen Minuten ist es öffentlich.') },
      ],
    );

  const takeBack = () =>
    Alert.alert('Nicht mehr öffentlich?', 'Wir bitten um Löschung des öffentlichen Profils. Kopien bei anderen können bleiben. Dein Eintrag in der App bleibt.', [
      { text: 'Abbrechen', style: 'cancel' },
      { text: 'Zurücknehmen', style: 'destructive', onPress: () => void save(false, 'Dein Profil wird zurückgenommen.') },
    ]);

  const release = (remove: boolean) =>
    Alert.alert(
      remove ? 'Eintrag löschen?' : 'Eintrag zurückgeben?',
      `${remove ? 'Der Eintrag verschwindet und wird nicht neu angelegt.' : 'Der Eintrag gilt danach wieder als automatisch erstellt.'} Dein öffentliches Profil nehmen wir zurück, Kopien bei anderen können aber bleiben.`,
      [
        { text: 'Abbrechen', style: 'cancel' },
        {
          text: remove ? 'Löschen' : 'Zurückgeben',
          style: 'destructive',
          onPress: async () => {
            if (!signer || !accountId) return;
            setBusy(true);
            const r = await releaseListing(signer, accountId, remove);
            setBusy(false);
            if (!r.ok) {
              Alert.alert('Das hat nicht geklappt', r.message);
              return;
            }
            void refreshAccounts();
            showSnackbar({ message: remove ? 'Eintrag gelöscht' : 'Eintrag zurückgegeben', duration: 4000 });
            router.replace('/explore' as any);
          },
        },
      ],
    );

  /** The Safe steps live in the organisation's settings, which show the active account. */
  const openSafe = async () => {
    if (!accountId || !ownedAccounts.some((a) => a.id === accountId)) return;
    await switchAccount(accountId);
    router.push('/org/settings' as any);
  };

  if (!form || !listing) {
    return (
      <ListingScreen title="Eintrag bearbeiten">
        {error ? (
          <>
            <Body>{error}</Body>
            <PrimaryAction label="Erneut versuchen" onPress={() => void load()} />
          </>
        ) : (
          <ListSkeleton rows={6} avatar={false} />
        )}
      </ListingScreen>
    );
  }

  return (
    <ListingScreen title="Eintrag bearbeiten">
      <FormInput label="Name" value={form.name} onChangeText={(name) => set({ name })} maxLength={120} />
      <FormInput label="Beschreibung" value={form.about ?? ''} onChangeText={(about) => set({ about })} multiline style={{ minHeight: 90 }} maxLength={2000} />
      <FormInput label="Adresse" value={form.address ?? ''} onChangeText={(v) => set({ address: v })} maxLength={200} />
      <FormInput label="Telefon" value={form.phone ?? ''} onChangeText={(phone) => set({ phone })} keyboardType="phone-pad" maxLength={40} />
      <FormInput label="Website" value={form.website ?? ''} onChangeText={(website) => set({ website })} keyboardType="url" autoCapitalize="none" autoCorrect={false} maxLength={300} />

      <Heading>Öffnungszeiten</Heading>
      {DAYS.map(({ key, label }) => {
        const d = form.opening_hours?.[key];
        const open = !!d && !d.closed;
        return (
          <View key={key} style={styles.day}>
            <Text style={[styles.dayLabel, { color: colors.textPrimary }]}>{label}</Text>
            {open ? (
              <View style={styles.times}>
                <FormInput value={d.open} onChangeText={(v) => setDay(key, { open: v })} placeholder="09:00" maxLength={5} style={styles.time} accessibilityLabel={`${label} öffnet`} />
                <Text style={{ color: colors.textTertiary }}>–</Text>
                <FormInput value={d.close} onChangeText={(v) => setDay(key, { close: v })} placeholder="18:00" maxLength={5} style={styles.time} accessibilityLabel={`${label} schließt`} />
              </View>
            ) : (
              <Text style={[styles.closed, { color: colors.textTertiary }]}>Geschlossen</Text>
            )}
            <Switch
              value={open}
              onValueChange={(on) => setDay(key, on ? { closed: false, open: d?.open || '09:00', close: d?.close || '18:00' } : { closed: true })}
              trackColor={{ false: colors.border, true: colors.primary }}
              accessibilityLabel={`${label} geöffnet`}
            />
          </View>
        );
      })}
      <PrimaryAction label="Speichern" onPress={() => void save(null, 'Gespeichert')} busy={busy} />

      <View style={[styles.section, { borderTopColor: colors.border }]}>
        <Heading>Öffentliches Profil</Heading>
        <Body>
          {isPublic
            ? 'Dein Profil ist öffentlich. Änderungen am Eintrag erscheinen dort erst, wenn du es aktualisierst.'
            : 'Andere Apps können deinen Betrieb zeigen, wenn du ihn öffentlich machst. Du bestimmst, was sie sehen. Achte bei Adresse und Telefon darauf, dass es nicht deine privaten sind.'}
        </Body>
        <View style={styles.checkRow}>
          <Ionicons name="checkbox" size={22} color={colors.textTertiary} />
          <Text style={[styles.checkLabel, { color: colors.textSecondary }]}>Name, Art des Betriebs und Ort (immer dabei)</Text>
        </View>
        {available.map((f) => {
          const on = ticked.includes(f);
          return (
            <Pressable
              key={f}
              onPress={() => setTicked((t) => (on ? t.filter((x) => x !== f) : [...t, f]))}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              style={styles.checkRow}
            >
              <Ionicons name={on ? 'checkbox' : 'square-outline'} size={22} color={on ? colors.primary : colors.textTertiary} />
              <Text style={[styles.checkLabel, { color: colors.textPrimary }]}>{PUBLIC_FIELD_LABELS[f]}</Text>
            </Pressable>
          );
        })}
        <Pressable
          onPress={publish}
          disabled={busy}
          accessibilityRole="button"
          style={({ pressed }) => [styles.secondary, { borderColor: colors.border }, (pressed || busy) && { opacity: 0.6 }]}
        >
          <Text style={[styles.secondaryLabel, { color: colors.textPrimary }]}>{isPublic ? 'Öffentliches Profil aktualisieren' : 'Öffentlich machen'}</Text>
        </Pressable>
        {isPublic ? <TextAction label="Nicht mehr öffentlich zeigen" onPress={takeBack} disabled={busy} /> : null}
      </View>

      {isPublic ? (
        <View style={[styles.section, { borderTopColor: colors.border }]}>
          <Heading>Verifizierung</Heading>
          {listing.confirmation === 'claimed' ? (
            <Body>Dein Betrieb ist verifiziert.</Body>
          ) : (
            <>
              <Body>Für das Häkchen braucht deine Organisation einen Safe. Attester aus deiner Gemeinde bestätigen ihn, danach gleichst du ihn einmal ab.</Body>
              <TextAction label="Zum Safe" onPress={() => void openSafe()} disabled={busy} />
            </>
          )}
        </View>
      ) : null}

      <View style={[styles.section, { borderTopColor: colors.border }]}>
        <TextAction label="Eintrag zurückgeben" onPress={() => release(false)} disabled={busy} />
        <TextAction label="Eintrag löschen" onPress={() => release(true)} disabled={busy} danger />
      </View>
    </ListingScreen>
  );
}

const styles = StyleSheet.create({
  day: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 },
  dayLabel: { width: 92, fontSize: 14, fontFamily: fontFamily.medium },
  times: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  time: { flex: 1, textAlign: 'center' },
  closed: { flex: 1, fontSize: 14, fontFamily: fontFamily.regular },
  section: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 12, paddingTop: 8, gap: 8 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  checkLabel: { flex: 1, fontSize: 15, fontFamily: fontFamily.regular },
  secondary: { minHeight: 48, borderWidth: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  secondaryLabel: { fontSize: 15, fontFamily: fontFamily.semiBold },
});
