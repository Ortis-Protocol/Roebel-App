import React, { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSnackbar } from '@/context/SnackbarContext';
import { useChatAccount } from '@/context/ChatContext';
import { AGENT_GRANT_DAYS, type AgentKey } from '@/lib/chat/agent-key';
import { allowAgentPublishing, endAgentPublishing } from '@/lib/chat/agent-key-runtime';
import { useAgentView } from '@/lib/chat/agent-store';
import { fetchAgentKey } from '@/lib/chat/api';
import { formatDay } from '@/lib/nostr/app-keys/grants';
import { BlackPillButton, ScreenMessage, SettingsListSkeleton, chatFont, chatSize, useChatSheets, useChatTokens } from '@/components/chat';
import { SettingsHeader } from '@/components/chat/SettingsHeader';

type Point = { icon: keyof typeof Ionicons.glyphMap; title: string; text: string };

const messageOf = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

function pointsFor(name: string, end: string): Point[] {
  return [
    {
      icon: 'create-outline',
      title: 'Beiträge und Kommentare im Feed',
      text: `Mehr nicht: ${name} kann dein Profil nicht ändern und nichts bezahlen.`,
    },
    {
      icon: 'checkmark-circle-outline',
      title: 'Du gibst jeden Text frei',
      text: `${name} zeigt dir jeden Text, bevor er veröffentlicht wird.`,
    },
    {
      icon: 'eye-outline',
      title: 'Alle sehen, dass eine KI geholfen hat',
      text: `Unter dem Beitrag steht dein Name und „über ${name} (KI)“. Auch diese Erlaubnis ist öffentlich.`,
    },
    { icon: 'calendar-outline', title: end, text: 'Du kannst die Erlaubnis jederzeit beenden.' },
  ];
}

/** Allow or end one agent's permission to publish in the person's name (OSP-16). */
export default function AgentPublishingScreen() {
  const t = useChatTokens();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ botId: string }>();
  const botId = typeof params.botId === 'string' ? params.botId : '';
  const account = useChatAccount();
  const agents = useAgentView(account);
  const { confirm } = useChatSheets();
  const { showSnackbar } = useSnackbar();
  const [key, setKey] = useState<AgentKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const name = agents.view?.agents.find((a) => a.botId === botId)?.name || 'Dein Agent';

  const load = useCallback(async () => {
    if (!account || !botId) return;
    try {
      setKey(await fetchAgentKey(account, botId));
      setError(null);
    } catch (err) {
      setError(messageOf(err, 'Die Erlaubnis konnte nicht geladen werden.'));
    }
  }, [account, botId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const run = async (work: () => Promise<AgentKey>, done: string) => {
    setBusy(true);
    try {
      setKey(await work());
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showSnackbar({ message: done });
    } catch (err) {
      showSnackbar({ message: messageOf(err, 'Das hat nicht geklappt. Bitte versuche es noch einmal.') });
      void load();
    } finally {
      setBusy(false);
    }
  };

  const allow = () => {
    if (!account || busy) return;
    void run(() => allowAgentPublishing(account, botId), `${name} darf jetzt für dich veröffentlichen`);
  };

  const end = async () => {
    if (!account || busy) return;
    const ok = await confirm({
      title: 'Erlaubnis beenden?',
      message: `${name} kann danach keine Beiträge und Kommentare mehr für dich veröffentlichen. Bisherige bleiben stehen.`,
      confirmLabel: 'Erlaubnis beenden',
      destructive: true,
      icon: 'close-circle-outline',
    });
    if (ok) void run(() => endAgentPublishing(account, botId, key?.appKey ?? null), 'Erlaubnis beendet');
  };

  let body: React.ReactNode;
  if (!account) {
    body = <ScreenMessage text="Melde dich im Chat an, um das einzustellen." />;
  } else if (!key && error) {
    body = <ScreenMessage text={error} actionLabel="Erneut versuchen" onAction={() => void load()} />;
  } else if (!key) {
    body = <SettingsListSkeleton rows={4} withIcon style={styles.skeleton} />;
  } else if (!key.available && key.state !== 'active') {
    body = <ScreenMessage text="Diese Einstellung ist für dein Konto noch nicht verfügbar." />;
  } else {
    const active = key.state === 'active';
    const points = pointsFor(name, active && key.until ? `Gültig bis ${formatDay(key.until)}` : `Gilt ${AGENT_GRANT_DAYS} Tage`);
    body = (
      <>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Text style={[styles.title, { color: t.textPrimary }]} accessibilityRole="header">
            {active ? `${name} darf für dich veröffentlichen` : `Darf ${name} für dich veröffentlichen?`}
          </Text>
          {key.state === 'ended' ? (
            <Text style={[styles.status, { color: t.textSecondary }]}>
              Du hast die Erlaubnis beendet. {name} veröffentlicht gerade nichts für dich.
            </Text>
          ) : key.state === 'expired' ? (
            <Text style={[styles.status, { color: t.textSecondary }]}>Die letzte Erlaubnis ist abgelaufen.</Text>
          ) : null}
          <View style={styles.points}>
            {points.map((p) => (
              <View key={p.icon} style={styles.point}>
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
          {active && key.appKey ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/settings/app-entries', params: { app: key.appKey } } as unknown as Href)}
              hitSlop={8}
              style={({ pressed }) => [styles.link, { opacity: pressed ? 0.6 : 1 }]}
            >
              <Text style={[styles.linkText, { color: t.textPrimary }]}>Veröffentlichtes ansehen</Text>
            </Pressable>
          ) : null}
        </ScrollView>
        <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
          <BlackPillButton
            label={active ? 'Erlaubnis beenden' : key.state === 'none' ? 'Erlauben' : 'Wieder erlauben'}
            loading={busy}
            onPress={() => (active ? void end() : allow())}
          />
        </View>
      </>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: t.background }]}>
      <SettingsHeader title="In deinem Namen" />
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  skeleton: { marginHorizontal: chatSize.screenPadH, marginTop: 8 },
  content: { paddingHorizontal: chatSize.screenPadH + 6, paddingTop: 20, paddingBottom: 24 },
  title: { fontFamily: chatFont.semiBold, fontSize: 26, lineHeight: 32, letterSpacing: -0.4 },
  status: { fontFamily: chatFont.regular, fontSize: 15, lineHeight: 21, marginTop: 8 },
  points: { marginTop: 28, gap: 24 },
  point: { flexDirection: 'row', gap: 14 },
  iconCircle: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  pointBody: { flex: 1, minWidth: 0 },
  pointTitle: { fontFamily: chatFont.semiBold, fontSize: 16, lineHeight: 21 },
  pointText: { fontFamily: chatFont.regular, fontSize: 15, lineHeight: 21, marginTop: 2 },
  link: { marginTop: 28, minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { fontFamily: chatFont.semiBold, fontSize: 15, textDecorationLine: 'underline' },
  footer: { paddingHorizontal: chatSize.screenPadH, paddingTop: 12 },
});
