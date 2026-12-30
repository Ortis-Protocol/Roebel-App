import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSnackbar } from '@/context/SnackbarContext';
import { useChatAccount, useChatBootstrap } from '@/context/ChatContext';
import { fetchDataAccess } from '@/lib/chat/api';
import { restoreAccess, withdrawAccess, type DataAccess } from '@/lib/chat/data-access';
import { dataAccessDeps } from '@/lib/chat/data-access-runtime';
import { BlackPillButton, ScreenMessage, SettingsListSkeleton, chatFont, chatSize, useChatSheets, useChatTokens } from '@/components/chat';
import { SettingsHeader } from '@/components/chat/SettingsHeader';

type Point = { icon: keyof typeof Ionicons.glyphMap; title: string; text: string };

const ACTIVE: Point[] = [
  {
    icon: 'lock-closed-outline',
    title: 'Verschlüsselt gespeichert',
    text: 'Deine Chats, dein Gedächtnis und dein Wiki liegen verschlüsselt auf unserem Server.',
  },
  {
    icon: 'time-outline',
    title: 'Dein Assistent darf sie öffnen',
    text: 'So kann er dir antworten und Routinen ausführen, auch wenn du nicht da bist.',
  },
  {
    icon: 'key-outline',
    title: 'Du hast deinen eigenen Schlüssel',
    text: 'Du kannst den Zugriff jederzeit entziehen und später wieder erlauben.',
  },
];

const WITHDRAWN: Point[] = [
  {
    icon: 'pause-circle-outline',
    title: 'Dein Assistent ist pausiert',
    text: 'Er antwortet nicht, führt keine Routinen aus und liest keine Mails. Chats mit Menschen laufen normal weiter.',
  },
  {
    icon: 'chatbubbles-outline',
    title: 'Nichts ist gelöscht',
    text: 'Deine Chats mit ihm sind wieder da, sobald du den Zugriff erlaubst.',
  },
  {
    icon: 'key-outline',
    title: 'Nur du hast den Schlüssel',
    text: 'Er gehört zu deinem Konto. Verlierst du dein Konto, kann niemand diese Chats wieder öffnen.',
  },
];

function formatDate(iso: string | null): string | null {
  const d = iso ? new Date(iso) : null;
  if (!d || !Number.isFinite(d.getTime())) return null;
  return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
}

const messageOf = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

/** "Datenzugriff": take away or give back the server's access to the person's encrypted AI data. */
export default function ChatDataAccessScreen() {
  const t = useChatTokens();
  const insets = useSafeAreaInsets();
  const account = useChatAccount();
  const { refresh } = useChatBootstrap();
  const { confirm } = useChatSheets();
  const { showSnackbar } = useSnackbar();
  const [access, setAccess] = useState<DataAccess | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!account) return;
    try {
      setAccess(await fetchDataAccess(account));
      setError(null);
    } catch (err) {
      setError(messageOf(err, 'Der Datenzugriff konnte nicht geladen werden.'));
    }
  }, [account]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const change = async (to: 'withdrawn' | 'active') => {
    if (!account || busy) return;
    if (to === 'withdrawn') {
      const ok = await confirm({
        title: 'Zugriff entziehen?',
        message: 'Dein Assistent wird pausiert und deine Chats mit ihm sind gesperrt, bis du den Zugriff wieder erlaubst.',
        confirmLabel: 'Zugriff entziehen',
        destructive: true,
        icon: 'lock-closed-outline',
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const deps = dataAccessDeps(account);
      setAccess(await (to === 'withdrawn' ? withdrawAccess(deps) : restoreAccess(deps)));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showSnackbar({ message: to === 'withdrawn' ? 'Zugriff entzogen' : 'Dein Assistent ist wieder da' });
      void refresh();
    } catch (err) {
      showSnackbar({ message: messageOf(err, 'Das hat nicht geklappt. Bitte versuche es noch einmal.') });
      // A lost answer may still have gone through: show what the server says.
      void load();
    } finally {
      setBusy(false);
    }
  };

  let body: React.ReactNode;
  if (!account) {
    body = <ScreenMessage text="Melde dich im Chat an, um deinen Datenzugriff zu sehen." />;
  } else if (!access && error) {
    body = <ScreenMessage text={error} actionLabel="Erneut versuchen" onAction={() => void load()} />;
  } else if (!access) {
    body = <SettingsListSkeleton rows={3} withIcon style={styles.skeleton} />;
  } else if (!access.available) {
    body = <ScreenMessage text="Diese Einstellung ist für dein Konto noch nicht verfügbar." />;
  } else {
    const withdrawn = access.state === 'withdrawn';
    const since = withdrawn ? formatDate(access.withdrawnAt) : null;
    body = (
      <>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Text style={[styles.title, { color: t.textPrimary }]} accessibilityRole="header">
            {withdrawn ? 'Zugriff entzogen' : 'Zugriff erlaubt'}
          </Text>
          {since ? <Text style={[styles.since, { color: t.textSecondary }]}>Seit {since}</Text> : null}
          <View style={styles.points}>
            {(withdrawn ? WITHDRAWN : ACTIVE).map((p) => (
              <View key={p.title} style={styles.point}>
                <View style={[styles.iconCircle, { backgroundColor: t.bubbleBot }]}>
                  <Ionicons name={p.icon} size={22} color={t.icon} />
                </View>
                <View style={styles.pointBody}>
                  <Text style={[styles.pointTitle, { color: t.textPrimary }]}>{p.title}</Text>
                  <Text style={[styles.pointText, { color: t.textSecondary }]}>{p.text}</Text>
                </View>
              </View>
            ))}
          </View>
          <Text style={[styles.note, { color: t.textSecondary }]}>
            {withdrawn
              ? 'Verbundene Konten wie Google trennst du unter „Verbindungen“.'
              : 'Beim Antworten sieht auch der KI-Anbieter die Nachrichten, die dafür nötig sind.'}
          </Text>
        </ScrollView>
        <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
          <BlackPillButton
            label={withdrawn ? 'Zugriff erlauben' : 'Zugriff entziehen'}
            loading={busy}
            onPress={() => void change(withdrawn ? 'active' : 'withdrawn')}
          />
        </View>
      </>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: t.background }]}>
      <SettingsHeader title="Datenzugriff" />
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  skeleton: { marginHorizontal: chatSize.screenPadH, marginTop: 8 },
  content: { paddingHorizontal: chatSize.screenPadH + 6, paddingTop: 20, paddingBottom: 24 },
  title: { fontFamily: chatFont.semiBold, fontSize: 26, lineHeight: 32, letterSpacing: -0.4 },
  since: { fontFamily: chatFont.regular, fontSize: 15, marginTop: 4 },
  points: { marginTop: 28, gap: 24 },
  point: { flexDirection: 'row', gap: 14 },
  iconCircle: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  pointBody: { flex: 1, minWidth: 0 },
  pointTitle: { fontFamily: chatFont.semiBold, fontSize: 16, lineHeight: 21 },
  pointText: { fontFamily: chatFont.regular, fontSize: 15, lineHeight: 21, marginTop: 2 },
  note: { fontFamily: chatFont.regular, fontSize: 14, lineHeight: 20, marginTop: 28 },
  footer: { paddingHorizontal: chatSize.screenPadH, paddingTop: 12 },
});
