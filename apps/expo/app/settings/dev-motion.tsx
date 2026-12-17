/**
 * Developer playground for the motion system (Einstellungen → Entwickler →
 * "Bewegung & Haptik testen"). Renders every state of the shared primitives
 * so they can be checked on a device: light/dark, reduced motion, rapid taps,
 * long German labels, drag reversals, Android Back inside the tray.
 */
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import ChevronLeftIcon from '@/assets/icons/chevron-left.svg';
import { Button, type ButtonStatus } from '@/components/ui/Button';
import { AnimatedIconSwap, AnimatedLabel } from '@/components/ui/Swap';
import { AnimatedNumber } from '@/components/ui/AnimatedNumber';
import { Input } from '@/components/ui/Input';
import { AmountInput } from '@/components/ui/AmountInput';
import { DynamicTray, TRAY_INNER_RADIUS, useTray } from '@/components/ui/DynamicTray';
import BottomDrawer from '@/components/BottomDrawer';
import PressableScale from '@/components/PressableScale';
import { haptic, type HapticKind } from '@/lib/haptics';
import { parseAmount } from '@/lib/amount-input';
import { notify } from '@/lib/toast';

const BALANCE = 1250;

export default function DevMotionScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityLabel="Zurück">
          <ChevronLeftIcon width={24} height={24} color={colors.textPrimary} />
        </Pressable>
        <Text style={[styles.topTitle, { color: colors.textPrimary }]}>Bewegung & Haptik</Text>
        <View style={{ width: 24 }} />
      </View>
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 40 }]}>
        <ButtonsSection />
        <SwapSection />
        <NumberSection />
        <InputSection />
        <TraySection />
        <KeyboardTraySection />
        <ToastSection />
        <DrawerSection />
        <HapticsSection />
      </ScrollView>
    </View>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.section, { borderColor: colors.border }]}>
      <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{title}</Text>
      {note ? <Text style={[styles.note, { color: colors.textSecondary }]}>{note}</Text> : null}
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

// ─── Buttons ────────────────────────────────────────────────────────────────

function ButtonsSection() {
  const { colors } = useTheme();
  const [status, setStatus] = useState<ButtonStatus>('idle');
  const [fail, setFail] = useState(false);

  const run = () => {
    setStatus('loading');
    setTimeout(() => {
      setStatus(fail ? 'error' : 'success');
      setFail((f) => !f);
      setTimeout(() => setStatus('idle'), 1600);
    }, 1400);
  };

  return (
    <Section
      title="Button"
      note="Tippen: lädt, dann abwechselnd Erfolg / Fehler. Schnell doppelt tippen – im Ladezustand passiert nichts."
    >
      <Button
        title="Münzen senden"
        loadingTitle="Wird gesendet …"
        successTitle="Gesendet"
        errorTitle="Nicht gesendet"
        status={status}
        onPress={run}
        trailingIcon={<Ionicons name="arrow-forward" size={18} color={colors.onPrimary} />}
      />
      <Button title="Zweitaktion" variant="secondary" onPress={() => {}} />
      <Button title="Abbrechen" variant="ghost" onPress={() => {}} />
      <Button title="Konto löschen" variant="destructive" onPress={() => {}} />
      <Button title="Nicht verfügbar" disabled onPress={() => {}} />
      <Button
        title="Veranstaltungsbenachrichtigungen für die ganze Gemeinde aktivieren"
        variant="secondary"
        onPress={() => {}}
      />
      <View style={styles.row}>
        <Button
          title="Kurz"
          size="md"
          fullWidth={false}
          status={status}
          loadingTitle="Lädt"
          successTitle="Fertig, danke!"
          onPress={run}
        />
      </View>
    </Section>
  );
}

// ─── Swaps ──────────────────────────────────────────────────────────────────

const STATES = ['Wird geprüft …', 'Sicher', 'Bestätigt'];

function SwapSection() {
  const { colors } = useTheme();
  const [i, setI] = useState(0);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const [visible, setVisible] = useState(false);

  const copy = () => {
    setCopied(true);
    haptic.light();
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <Section title="Text- und Symbolwechsel" note="Text gleitet 4 px, Symbole wachsen aus 0,25.">
      <Pressable onPress={() => setI((n) => (n + 1) % STATES.length)} style={styles.rowStart}>
        <AnimatedLabel align="start" style={[styles.big, { color: colors.textPrimary }]}>
          {STATES[i]}
        </AnimatedLabel>
      </Pressable>
      <View style={styles.row}>
        <IconChip onPress={copy} label={copied ? 'Kopiert' : 'Kopieren'}>
          <AnimatedIconSwap state={copied ? 'done' : 'copy'}>
            <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={22} color={colors.textPrimary} />
          </AnimatedIconSwap>
        </IconChip>
        <IconChip onPress={() => setSaved((s) => !s)} label={saved ? 'Gemerkt' : 'Merken'}>
          <AnimatedIconSwap state={saved ? 'on' : 'off'}>
            <Ionicons name={saved ? 'bookmark' : 'bookmark-outline'} size={22} color={colors.textPrimary} />
          </AnimatedIconSwap>
        </IconChip>
        <IconChip onPress={() => setVisible((v) => !v)} label={visible ? 'Verbergen' : 'Anzeigen'}>
          <AnimatedIconSwap state={visible ? 'on' : 'off'}>
            <Ionicons name={visible ? 'eye-off-outline' : 'eye-outline'} size={22} color={colors.textPrimary} />
          </AnimatedIconSwap>
        </IconChip>
      </View>
    </Section>
  );
}

function IconChip({ children, onPress, label }: { children: React.ReactNode; onPress: () => void; label: string }) {
  const { colors } = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      haptic="selection"
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.chip, { backgroundColor: colors.surface }]}
    >
      {children}
    </PressableScale>
  );
}

// ─── Numbers ────────────────────────────────────────────────────────────────

function NumberSection() {
  const { colors } = useTheme();
  const [n, setN] = useState(BALANCE);
  const change = (d: number) => setN((v) => Math.max(0, v + d));
  return (
    <Section title="Zahlen" note="Nur die Ziffern, die sich ändern, rollen. 999 → 1.000 bekommt eine neue Spalte.">
      <AnimatedNumber
        value={n}
        suffix=" Münzen"
        style={[styles.balance, { color: colors.textPrimary }]}
      />
      <AnimatedNumber
        value={n / 7}
        format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }}
        suffix=" €"
        style={[styles.small, { color: colors.textSecondary }]}
      />
      <View style={styles.row}>
        <Button title="−1" size="md" variant="secondary" fullWidth={false} onPress={() => change(-1)} />
        <Button title="+1" size="md" variant="secondary" fullWidth={false} onPress={() => change(1)} />
        <Button title="+250" size="md" variant="secondary" fullWidth={false} onPress={() => change(250)} />
        <Button title="Zufall" size="md" variant="secondary" fullWidth={false} onPress={() => setN(Math.round(Math.random() * 20000))} />
      </View>
    </Section>
  );
}

// ─── Input ──────────────────────────────────────────────────────────────────

function InputSection() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    setError(/.+@.+\..+/.test(email) ? null : 'Bitte gib eine gültige E-Mail-Adresse ein.');
  };
  return (
    <Section title="Eingabefeld" note="Fokus-Rahmen, Löschen-Knopf, Fehler schüttelt einmal.">
      <Input
        label="E-Mail"
        placeholder="name@beispiel.de"
        keyboardType="email-address"
        autoCapitalize="none"
        value={email}
        onChangeText={(t) => {
          setEmail(t);
          if (error) setError(null);
        }}
        error={error}
        hint="Wir schicken dir einen Anmeldelink."
        onSubmitEditing={submit}
      />
      <Button title="Prüfen" variant="secondary" onPress={submit} />
    </Section>
  );
}

// ─── Dynamic tray ───────────────────────────────────────────────────────────

function TraySection() {
  const [open, setOpen] = useState(false);
  return (
    <Section
      title="Dynamisches Fenster"
      note="Drei Schritte. Höhe passt sich an, Ziehen nach oben federt, schnelles Wischen nach unten schließt, Android-Zurück geht einen Schritt zurück."
    >
      <Button title="Münzen senden" onPress={() => setOpen(true)} />
      <DynamicTray
        visible={open}
        onClose={() => setOpen(false)}
        initialStep="amount"
        steps={{
          amount: { title: 'Betrag', render: () => <AmountStep /> },
          confirm: { title: 'Bestätigen', render: (p) => <ConfirmStep amount={String(p.amount ?? '')} /> },
          done: { title: 'Gesendet', render: (p) => <DoneStep amount={String(p.amount ?? '')} /> },
        }}
      />
    </Section>
  );
}

function AmountStep() {
  const tray = useTray();
  const [raw, setRaw] = useState('');
  return (
    <View style={styles.step}>
      <AmountInput
        value={raw}
        onChangeValue={setRaw}
        max={BALANCE}
        unit="Münzen"
        caption={`Verfügbar: ${BALANCE.toLocaleString('de-DE')} Münzen`}
      />
      <Button
        title="Weiter"
        disabled={parseAmount(raw) <= 0}
        onPress={() => tray.push('confirm', { amount: raw })}
      />
    </View>
  );
}

function ConfirmStep({ amount }: { amount: string }) {
  const { colors } = useTheme();
  const tray = useTray();
  const [status, setStatus] = useState<ButtonStatus>('idle');
  const send = () => {
    setStatus('loading');
    setTimeout(() => {
      setStatus('success');
      setTimeout(() => tray.replace('done', { amount }), 500);
    }, 1200);
  };
  return (
    <View style={styles.step}>
      <View style={[styles.summary, { backgroundColor: colors.surface, borderRadius: TRAY_INNER_RADIUS }]}>
        <SummaryRow label="An" value="Bäckerei Müller" />
        <SummaryRow label="Betrag" value={`${amount} Münzen`} />
        <SummaryRow label="Gebühr" value="Keine" />
      </View>
      <Button
        title="Jetzt senden"
        loadingTitle="Wird gesendet …"
        successTitle="Gesendet"
        status={status}
        onPress={send}
      />
    </View>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.summaryRow}>
      <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>{label}</Text>
      <Text style={[styles.summaryValue, { color: colors.textPrimary }]}>{value}</Text>
    </View>
  );
}

function DoneStep({ amount }: { amount: string }) {
  const { colors } = useTheme();
  const tray = useTray();
  return (
    <View style={[styles.step, styles.center]}>
      <View style={[styles.doneIcon, { backgroundColor: colors.successBackground }]}>
        <Ionicons name="checkmark" size={32} color={colors.success} />
      </View>
      <Text style={[styles.big, { color: colors.textPrimary, textAlign: 'center' }]}>
        {amount} Münzen gesendet
      </Text>
      <Text style={[styles.note, { color: colors.textSecondary, textAlign: 'center' }]}>
        Bäckerei Müller hat sie sofort erhalten.
      </Text>
      <Button title="Fertig" variant="secondary" onPress={tray.dismiss} />
    </View>
  );
}

// ─── Tray with keyboard ─────────────────────────────────────────────────────

function KeyboardTraySection() {
  const [open, setOpen] = useState(false);
  return (
    <Section
      title="Fenster mit Tastatur"
      note="Das Fenster steigt bildgenau mit der Tastatur (react-native-keyboard-controller), auch im Android-Modal."
    >
      <Button title="Notiz schreiben" variant="secondary" onPress={() => setOpen(true)} />
      <DynamicTray
        visible={open}
        onClose={() => setOpen(false)}
        initialStep="note"
        steps={{
          note: { title: 'Notiz', render: () => <NoteStep /> },
          saved: { title: 'Gespeichert', render: () => <SavedStep /> },
        }}
      />
    </Section>
  );
}

function NoteStep() {
  const tray = useTray();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <View style={styles.step}>
      <Input
        label="Notiz an die Bäckerei"
        placeholder="z. B. Danke für die Brötchen!"
        value={text}
        onChangeText={(t) => {
          setText(t);
          if (error) setError(null);
        }}
        error={error}
        autoFocus
      />
      <Button
        title="Speichern"
        onPress={() => (text.trim().length < 3 ? setError('Mindestens 3 Zeichen.') : tray.push('saved'))}
      />
    </View>
  );
}

function SavedStep() {
  const { colors } = useTheme();
  const tray = useTray();
  return (
    <View style={[styles.step, styles.center]}>
      <Text style={[styles.big, { color: colors.textPrimary }]}>Notiz gespeichert</Text>
      <Button title="Fertig" variant="secondary" onPress={tray.dismiss} />
    </View>
  );
}

// ─── Toasts ─────────────────────────────────────────────────────────────────

function ToastSection() {
  const fake = (ok: boolean) =>
    new Promise<void>((resolve, reject) => setTimeout(() => (ok ? resolve() : reject(new Error('x'))), 1500));
  return (
    <Section title="Hinweise (Toasts)" note="Stapeln sich oben, nach oben wischen schließt. Jede Art hat ihre Haptik.">
      <View style={styles.wrap}>
        <Button title="Nachricht" size="md" variant="secondary" fullWidth={false} haptic="none" onPress={() => notify.message('Adresse kopiert')} />
        <Button title="Erfolg" size="md" variant="secondary" fullWidth={false} haptic="none" onPress={() => notify.success('Gesendet', { description: '25 Münzen an Bäckerei Müller' })} />
        <Button title="Fehler" size="md" variant="secondary" fullWidth={false} haptic="none" onPress={() => notify.error('Nicht gesendet', { description: 'Bitte später erneut versuchen.' })} />
        <Button title="Mit Aktion" size="md" variant="secondary" fullWidth={false} haptic="none" onPress={() => notify.message('Beitrag gelöscht', { action: { label: 'Rückgängig', onClick: () => notify.success('Wiederhergestellt') } })} />
        <Button title="Laden → Erfolg" size="md" variant="secondary" fullWidth={false} haptic="none" onPress={() => notify.promise(fake(true), { loading: 'Wird gesendet …', success: 'Gesendet', error: 'Fehlgeschlagen' })} />
        <Button title="Laden → Fehler" size="md" variant="secondary" fullWidth={false} haptic="none" onPress={() => notify.promise(fake(false), { loading: 'Wird gesendet …', success: 'Gesendet', error: 'Fehlgeschlagen' })} />
      </View>
    </Section>
  );
}

// ─── Drawer ─────────────────────────────────────────────────────────────────

function DrawerSection() {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <Section title="Bottom-Drawer" note="Gilt für alle Drawer der App: nach oben ziehen federt, Loslassen nimmt den Schwung mit.">
      <Button title="Drawer öffnen" variant="secondary" onPress={() => setOpen(true)} />
      <BottomDrawer visible={open} onClose={() => setOpen(false)}>
        <View style={styles.step}>
          <Text style={[styles.big, { color: colors.textPrimary }]}>Ein ganz normaler Drawer</Text>
          <Text style={[styles.note, { color: colors.textSecondary }]}>
            Zieh ihn nach oben und unten, kehr die Richtung mitten im Wischen um.
          </Text>
          <Button title="Schließen" onPress={() => setOpen(false)} />
        </View>
      </BottomDrawer>
    </Section>
  );
}

// ─── Haptics ────────────────────────────────────────────────────────────────

const HAPTICS: { kind: HapticKind; label: string }[] = [
  { kind: 'selection', label: 'Auswahl' },
  { kind: 'light', label: 'Leicht' },
  { kind: 'medium', label: 'Mittel' },
  { kind: 'success', label: 'Erfolg' },
  { kind: 'warning', label: 'Warnung' },
  { kind: 'error', label: 'Fehler' },
];

function HapticsSection() {
  return (
    <Section title="Haptik" note="Die sechs Rückmeldungen, die die App verwendet.">
      <View style={styles.wrap}>
        {HAPTICS.map((h) => (
          <Button
            key={h.kind}
            title={h.label}
            size="md"
            variant="secondary"
            fullWidth={false}
            haptic="none"
            onPress={() => haptic[h.kind]()}
          />
        ))}
      </View>
    </Section>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: {
    height: 52,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topTitle: { fontFamily: fontFamily.heading, fontSize: 18 },
  body: { padding: 16, gap: 16 },
  section: { borderWidth: 1, borderRadius: 16, padding: 16 },
  sectionTitle: { fontFamily: fontFamily.heading, fontSize: 17 },
  sectionBody: { marginTop: 12, gap: 10 },
  note: { fontFamily: fontFamily.regular, fontSize: 13, lineHeight: 18, marginTop: 4 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  rowStart: { alignSelf: 'stretch', minHeight: 44, justifyContent: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  big: { fontFamily: fontFamily.heading, fontSize: 20 },
  balance: { fontFamily: fontFamily.heading, fontSize: 40 },
  small: { fontFamily: fontFamily.medium, fontSize: 15 },
  chip: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  step: { gap: 16, paddingTop: 4 },
  center: { alignItems: 'center' },
  summary: { padding: 16, gap: 12 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between' },
  summaryLabel: { fontFamily: fontFamily.regular, fontSize: 15 },
  summaryValue: { fontFamily: fontFamily.semiBold, fontSize: 15 },
  doneIcon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
});
