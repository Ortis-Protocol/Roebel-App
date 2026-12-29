import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import type { ChatConnector } from '@/lib/chat/api';
import type { ConnectorService } from '@/lib/chat/connector-catalog';
import { BlackPillButton } from '../BlackPillButton';
import { ShimmerLine } from '../Shimmer';
import { useChatTokens } from '../tokens';
import { ConnectFrame, DetailRow, Reveal, StageCard, TrustRow, connectStyles as styles } from './ConnectFrame';
import { SCENE_LOGO, type ScenePose } from './ConnectScene';
import { ServiceLogo } from './ServiceLogo';

export type ConnectPhase = 'intro' | 'secure' | 'verify' | 'tools' | 'done' | 'error';

export interface ConnectSheetProps {
  service: ConnectorService;
  phase: ConnectPhase;
  /** The stored connection, once there is one. */
  connector: ChatConnector | null;
  /** Why it failed (phase 'error'), or a short note on the intro. */
  message?: string | null;
  /** Refreshing or disconnecting. */
  busy?: boolean;
  onClose: () => void;
  onConnect: () => void;
  onDisconnect: () => void;
  onRefresh?: () => void;
  /** Opens a chat with the service's first question. */
  onTry?: () => void;
  /** One extra row, e.g. the approval link for an organisation's IT. */
  extra?: { label: string; onPress: () => void } | null;
}

const POSE: Record<ConnectPhase, ScenePose> = {
  intro: 'link', secure: 'orbit', verify: 'orbit', tools: 'link', done: 'done', error: 'broken',
};

function stageText(phase: ConnectPhase, name: string): { title: string; sub: string } {
  if (phase === 'verify') return { title: 'Konto wird bestätigt', sub: `${name} gibt den Zugang frei` };
  if (phase === 'tools') return { title: 'Funktionen werden geladen', sub: 'Gleich fertig' };
  return { title: 'Sichere Verbindung wird aufgebaut', sub: `Danach meldest du dich bei ${name} an` };
}

function connectedLabel(iso: string | undefined): string | null {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString()
    ? `Heute, ${time}`
    : d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Connect flow of one service: what it brings → signing in (live steps) → connected. Also manages a stored connection. */
export function ConnectSheet({
  service, phase, connector, message, busy, onClose, onConnect, onDisconnect, onRefresh, onTry, extra,
}: ConnectSheetProps) {
  const t = useChatTokens();
  const { colors } = useTheme();
  const [askDisconnect, setAskDisconnect] = useState(false);
  const name = service.name;
  const working = phase === 'secure' || phase === 'verify' || phase === 'tools';
  const view = working ? 'working' : phase;

  const head = {
    intro: { title: `${name} verbinden`, sub: message || 'Einmal anmelden, dann kann dein Assistent damit arbeiten.' },
    working: { title: `${name} wird verbunden`, sub: 'Das dauert meist nur ein paar Sekunden.' },
    done: { title: `${name} ist verbunden`, sub: 'Dein Assistent kann jetzt damit arbeiten.' },
    error: { title: 'Nicht verbunden', sub: message || `${name} konnte nicht verbunden werden.` },
  }[view];

  const disconnect = (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={() => (askDisconnect ? onDisconnect() : setAskDisconnect(true))}
      hitSlop={6}
      style={({ pressed }) => [styles.textButton, { opacity: pressed || busy ? 0.5 : 1 }]}
    >
      <Text style={[styles.textButtonLabel, { color: askDisconnect ? t.recordingRed : t.textSecondary }]}>
        {askDisconnect ? 'Wirklich trennen?' : 'Verbindung trennen'}
      </Text>
    </Pressable>
  );

  const trust = (
    <View style={styles.trust}>
      <TrustRow t={t} icon="lock" text={`Dein Passwort bleibt bei ${name}`} />
      <TrustRow t={t} icon="shield" text="Änderungen erst nach deiner Freigabe" />
      <TrustRow t={t} icon="rotate-ccw" text="Jederzeit wieder trennen" />
    </View>
  );

  const extraRow = extra ? (
    <Pressable accessibilityRole="button" onPress={extra.onPress} style={({ pressed }) => [styles.extra, { borderColor: t.separator, opacity: pressed ? 0.6 : 1 }]}>
      <Text style={[styles.extraText, { color: t.textPrimary }]}>{extra.label}</Text>
      <Feather name="chevron-right" size={18} color={t.textTertiary} />
    </Pressable>
  ) : null;

  const since = connectedLabel(connector?.connectedAt);

  return (
    <ConnectFrame
      logo={<ServiceLogo service={service} size={SCENE_LOGO} />}
      pose={POSE[phase]}
      view={view}
      title={head.title}
      sub={head.sub}
      onClose={onClose}
    >
      {view === 'intro' ? (
        <Reveal key="intro" index={1}>
          {service.can.length ? (
            <View style={[styles.card, { borderColor: t.separator }]}>
              {service.can.map((line, i) => (
                <View key={line} style={[styles.canRow, i > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.separator } : null]}>
                  <Feather name="check" size={17} color={t.check} />
                  <Text style={[styles.canText, { color: t.textPrimary }]}>{line}</Text>
                </View>
              ))}
            </View>
          ) : null}
          {extraRow}
          {trust}
          <BlackPillButton label={`Bei ${name} anmelden`} onPress={onConnect} style={styles.cta} />
        </Reveal>
      ) : null}

      {view === 'working' ? (
        <Reveal key="working" index={1}>
          <StageCard
            step={phase}
            steps={service.kind === 'mcp' ? ['secure', 'verify', 'tools'] : ['secure', 'verify']}
            {...stageText(phase, name)}
            accent={colors.primary}
            t={t}
          />
          {trust}
        </Reveal>
      ) : null}

      {view === 'done' ? (
        <Reveal key="done" index={2}>
          <View style={[styles.card, { borderColor: t.separator }]}>
            <View style={styles.accountRow}>
              <ServiceLogo service={service} size={38} />
              <Text numberOfLines={1} style={[styles.accountName, { color: t.textPrimary }]}>{connector?.name ?? name}</Text>
              <View style={[styles.badge, { backgroundColor: colors.successBackground }]}>
                <View style={[styles.badgeDot, { backgroundColor: t.check }]} />
                <Text style={[styles.badgeText, { color: t.check }]}>Aktiv</Text>
              </View>
            </View>
            {connector ? <DetailRow t={t} label="Funktionen" value={String(connector.toolCount)} /> : null}
            <DetailRow t={t} label="Änderungen" value="Mit Freigabe" />
            {since ? <DetailRow t={t} label="Verbunden" value={since} /> : null}
            {onRefresh ? (
              <Pressable accessibilityRole="button" disabled={busy} onPress={onRefresh} style={[styles.detailRow, { borderTopColor: t.separator }]}>
                {busy ? (
                  <ShimmerLine width={150} height={12} accessibilityLabel="Funktionen werden aktualisiert" />
                ) : (
                  <Text style={[styles.detailValue, { color: t.textPrimary }]}>Funktionen aktualisieren</Text>
                )}
              </Pressable>
            ) : null}
          </View>
          {extraRow}
          <BlackPillButton label={onTry ? 'Ausprobieren' : 'Fertig'} onPress={onTry ?? onClose} style={styles.cta} />
          {disconnect}
        </Reveal>
      ) : null}

      {view === 'error' ? (
        <Reveal key="error" index={1}>
          {extraRow}
          <BlackPillButton label={connector ? 'Neu verbinden' : 'Noch einmal versuchen'} onPress={onConnect} style={styles.cta} />
          {connector ? disconnect : null}
        </Reveal>
      ) : null}
    </ConnectFrame>
  );
}
