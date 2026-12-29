// "Eintrag übernehmen": prove that an automatically created entry is yours (OSP-19 section 3).
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { useActiveAccount } from 'thirdweb/react';
import { useTheme } from '@/context/ThemeContext';
import { useAccount } from '@/context/AccountContext';
import { useSnackbar } from '@/context/SnackbarContext';
import { fontFamily } from '@/constants/theme';
import { FormInput, ListSkeleton } from '@/components/org/OrgUI';
import { Body, Heading, ListingScreen, PrimaryAction, TextAction } from '@/components/place/ListingScreen';
import {
  claimCheck, claimConfirm, claimDispute, claimInfo, claimStart,
  type ClaimInfo, type ClaimMethod, type ClaimStarted, type VenueTable,
} from '@/lib/listings';

export default function ClaimListingScreen() {
  const { table, id, name } = useLocalSearchParams<{ table: VenueTable; id: string; name?: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const { showSnackbar } = useSnackbar();
  const { refreshAccounts } = useAccount();
  const signer = useActiveAccount();

  const [info, setInfo] = useState<ClaimInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [method, setMethod] = useState<ClaimMethod | null>(null);
  const [started, setStarted] = useState<ClaimStarted | null>(null);
  const [code, setCode] = useState('');
  const [reported, setReported] = useState(false);
  const [busy, setBusy] = useState(false);
  const title = name || 'diesen Eintrag';
  const address = signer?.address;

  const load = useCallback(async (): Promise<ClaimInfo | null> => {
    if (!signer || !id) return null;
    const r = await claimInfo(signer, { table, id });
    if (!r.ok) {
      setError(r.message);
      return null;
    }
    setError(null);
    setInfo(r.data);
    setMethod((m) => m ?? (r.data.email ? 'email' : r.data.website ? 'website' : 'in_person'));
    return r.data;
  }, [address, table, id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  const fail = (message: string) => Alert.alert('Das hat nicht geklappt', message);

  const done = async (accountId: string) => {
    await refreshAccounts();
    showSnackbar({ message: 'Der Eintrag gehört jetzt zu dir.', duration: 4000 });
    router.replace({ pathname: '/listing/profile', params: { account: accountId } } as any);
  };

  const start = () =>
    run(async () => {
      if (!signer || !method) return;
      const r = await claimStart(signer, { table, id }, method);
      if (r.ok) setStarted(r.data);
      else fail(r.message);
    });

  /** Email link or on-site confirmation happen elsewhere: ask whether it is done. */
  const checkDone = () =>
    run(async () => {
      if (!signer) return;
      if (started?.method === 'website') {
        const r = await claimCheck(signer, { table, id });
        if (r.ok) await done(r.data.account_id);
        else fail(r.message);
        return;
      }
      const now = await load();
      if (now?.state === 'mine' && now.account_id) await done(now.account_id);
      else if (now) showSnackbar({ message: 'Noch nicht bestätigt.', duration: 3000 });
    });

  const confirmForOther = () =>
    run(async () => {
      if (!signer) return;
      const r = await claimConfirm(signer, { table, id }, code);
      if (!r.ok) return fail(r.message);
      setCode('');
      showSnackbar({ message: 'Bestätigt. Der Eintrag ist übergeben.', duration: 4000 });
      await load();
    });

  const report = () =>
    run(async () => {
      if (!signer) return;
      const r = await claimDispute(signer, { table, id });
      if (r.ok) setReported(true);
      else fail(r.message);
    });

  const copy = async (value: string) => {
    await Clipboard.setStringAsync(value);
    showSnackbar({ message: 'Kopiert', duration: 2000 });
  };

  const option = (m: ClaimMethod, label: string, text: string) => (
    <Pressable
      key={m}
      onPress={() => setMethod(m)}
      accessibilityRole="radio"
      accessibilityState={{ checked: method === m }}
      style={[styles.option, { borderColor: method === m ? colors.primary : colors.border }]}
    >
      <Ionicons name={method === m ? 'radio-button-on' : 'radio-button-off'} size={20} color={method === m ? colors.primary : colors.textTertiary} />
      <View style={styles.optionText}>
        <Text style={[styles.optionLabel, { color: colors.textPrimary }]}>{label}</Text>
        <Body>{text}</Body>
      </View>
    </Pressable>
  );

  const renderBody = () => {
    if (error && !info) {
      return (
        <>
          <Body>{error}</Body>
          <PrimaryAction label="Erneut versuchen" onPress={() => void load()} />
        </>
      );
    }
    if (!info) return <ListSkeleton rows={3} avatar={false} />;

    if (info.state === 'mine') {
      return (
        <>
          <Heading>{title}</Heading>
          <Body>Dieser Eintrag gehört schon zu dir.</Body>
          <PrimaryAction label="Eintrag bearbeiten" onPress={() => router.replace({ pathname: '/listing/profile', params: { account: info.account_id } } as any)} />
        </>
      );
    }
    if (info.state === 'claimed') {
      return (
        <>
          <Heading>{title}</Heading>
          {reported ? (
            <Body>Danke, wir haben deine Meldung. Wir fragen bei beiden Seiten nach. Bis dahin ändert sich nichts.</Body>
          ) : (
            <>
              <Body>Jemand hat diesen Eintrag schon übernommen. Ist das dein Betrieb? Dann melde es uns. Wir prüfen, wem er gehört.</Body>
              <PrimaryAction label="Das ist mein Betrieb" onPress={report} busy={busy} />
            </>
          )}
        </>
      );
    }

    if (started) {
      return (
        <>
          {started.method === 'email' ? (
            <>
              <Heading>Öffne den Link in der E-Mail</Heading>
              <Body>Wir haben ihn an {started.email} geschickt. Er gilt 72 Stunden.</Body>
            </>
          ) : started.method === 'website' ? (
            <>
              <Heading>Lege den Code auf deine Website</Heading>
              <Body>Erstelle eine Textdatei mit diesem Code als Inhalt:</Body>
              <CodeBox value={started.code ?? ''} onCopy={copy} />
              <Body>Sie muss unter dieser Adresse erreichbar sein:</Body>
              <CodeBox value={started.url ?? ''} onCopy={copy} small />
              <Body>Du hast 72 Stunden Zeit. Danach kannst du die Datei löschen.</Body>
            </>
          ) : (
            <>
              <Heading>Zeig diesen Code vor Ort</Heading>
              <CodeBox value={started.code ?? ''} onCopy={copy} />
              <Body>
                Ein Attester aus deiner Gemeinde kommt vorbei, öffnet diesen Eintrag in der App und gibt den Code ein. Der Code gilt 72 Stunden.
              </Body>
            </>
          )}
          <PrimaryAction label={started.method === 'website' ? 'Code prüfen' : 'Ich habe bestätigt'} onPress={checkDone} busy={busy} />
          <TextAction label="Anderen Weg wählen" onPress={() => setStarted(null)} disabled={busy} />
        </>
      );
    }

    return (
      <>
        <Heading>Ist „{title}“ dein Betrieb?</Heading>
        <Body>Dann kannst du den Eintrag selbst pflegen. Zeig uns kurz, dass er zu dir gehört.</Body>
        <View accessibilityRole="radiogroup" style={styles.options}>
          {info.email ? option('email', 'Link per E-Mail', `An ${info.email}, die Adresse von deiner Website.`) : null}
          {info.website ? option('website', 'Code auf der Website', `Du legst eine kleine Datei auf ${info.website}.`) : null}
          {option('in_person', 'Vor Ort bestätigen', 'Ein Attester aus deiner Gemeinde kommt vorbei.')}
        </View>
        <PrimaryAction label="Weiter" onPress={start} busy={busy} disabled={!method} />
        {info.can_confirm ? (
          <View style={[styles.attester, { borderTopColor: colors.border }]}>
            <Heading>Für Attester</Heading>
            <Body>Du bist gerade im Betrieb und hast dich überzeugt, dass die Person dort verantwortlich ist? Gib ihren Code ein.</Body>
            <FormInput label="Code" value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} maxLength={12} />
            <TextAction label="Übernahme bestätigen" onPress={confirmForOther} disabled={busy || code.trim().length < 8} />
          </View>
        ) : null}
      </>
    );
  };

  return <ListingScreen title="Eintrag übernehmen">{renderBody()}</ListingScreen>;
}

function CodeBox({ value, onCopy, small }: { value: string; onCopy: (v: string) => void; small?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => onCopy(value)}
      accessibilityRole="button"
      accessibilityLabel={`${value}, kopieren`}
      style={({ pressed }) => [styles.code, { backgroundColor: colors.surfaceSecondary }, pressed && { opacity: 0.7 }]}
    >
      <Text style={[small ? styles.codeSmall : styles.codeText, { color: colors.textPrimary }]}>{value}</Text>
      <Ionicons name="copy-outline" size={18} color={colors.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  options: { gap: 8 },
  option: { flexDirection: 'row', gap: 12, borderWidth: 1, borderRadius: 12, padding: 14 },
  optionText: { flex: 1, gap: 2 },
  optionLabel: { fontSize: 15, fontFamily: fontFamily.semiBold },
  attester: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 16, paddingTop: 8, gap: 12 },
  code: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 12, padding: 16 },
  codeText: { flex: 1, fontSize: 22, letterSpacing: 2, fontFamily: fontFamily.semiBold },
  codeSmall: { flex: 1, fontSize: 13, lineHeight: 18, fontFamily: fontFamily.medium },
});
