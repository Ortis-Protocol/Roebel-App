import React, { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import BottomSheet, { BottomSheetBackdrop, BottomSheetScrollView } from '@gorhom/bottom-sheet';
import Animated, { Easing, FadeIn, FadeInDown, FadeOut, FadeOutUp, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import { useSheetStageIndexLink } from '@/components/ui/SheetStage';
import type { ChatConnector } from '@/lib/chat/api';
import type { ConnectorService } from '@/lib/chat/connector-catalog';
import { BlackPillButton } from '../BlackPillButton';
import { GlassCircleButton } from '../GlassCircleButton';
import { ShimmerLine } from '../Shimmer';
import { StageSheetModal } from '../StageSheetModal';
import { chatFont, useChatTokens, type ChatTokens } from '../tokens';
import { ConnectScene, type ScenePose } from './ConnectScene';
import { ProgressRing } from './ProgressRing';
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
const EASE = Easing.out(Easing.quad);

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

/** Fades a block in slightly after the one above it; plain fade under reduced motion. */
function Reveal({ index = 0, children }: { index?: number; children: React.ReactNode }) {
  const reduce = useReducedMotion();
  const entering = reduce
    ? FadeIn.duration(200)
    : FadeInDown.duration(300).delay(index * 100).easing(EASE).withInitialValues({ opacity: 0, transform: [{ translateY: 12 }] });
  return <Animated.View entering={entering}>{children}</Animated.View>;
}

function TrustRow({ icon, text, t }: { icon: keyof typeof Feather.glyphMap; text: string; t: ChatTokens }) {
  return (
    <View style={styles.trustRow}>
      <View style={[styles.trustIcon, { backgroundColor: t.closeCircle }]}>
        <Feather name={icon} size={15} color={t.textSecondary} />
      </View>
      <Text style={[styles.trustText, { color: t.textSecondary }]}>{text}</Text>
    </View>
  );
}

function StageCard({ phase, service, accent, t }: { phase: ConnectPhase; service: ConnectorService; accent: string; t: ChatTokens }) {
  const reduce = useReducedMotion();
  const steps: ConnectPhase[] = service.kind === 'mcp' ? ['secure', 'verify', 'tools'] : ['secure', 'verify'];
  const text = stageText(phase, service.name);
  return (
    <View style={[styles.card, styles.stageCard, { borderColor: t.separator }]} accessible accessibilityLiveRegion="polite" accessibilityLabel={`${text.title}. ${text.sub}`}>
      <ProgressRing size={28} stroke={2.5} color={accent} track={t.separator} value={0.4} spinning />
      <View style={styles.stageTextBox}>
        <Animated.View
          key={phase}
          entering={reduce ? FadeIn.duration(200) : FadeInDown.duration(300).delay(90).easing(EASE).withInitialValues({ opacity: 0, transform: [{ translateY: 10 }] })}
          exiting={reduce ? FadeOut.duration(120) : FadeOutUp.duration(150).easing(EASE)}
        >
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={[styles.stageTitle, { color: t.textPrimary }]}>
            {text.title}
          </Text>
          <Text numberOfLines={1} style={[styles.stageSub, { color: t.textSecondary }]}>
            {text.sub}
          </Text>
        </Animated.View>
      </View>
      <View style={styles.steps}>
        {steps.map((s) => (
          <View key={s} style={[styles.step, { backgroundColor: s === phase ? accent : t.separator }]} />
        ))}
      </View>
    </View>
  );
}

function DetailRow({ label, value, t }: { label: string; value: string; t: ChatTokens }) {
  return (
    <View style={[styles.detailRow, { borderTopColor: t.separator }]}>
      <Text style={[styles.detailLabel, { color: t.textSecondary }]}>{label}</Text>
      <Text style={[styles.detailValue, { color: t.textPrimary }]}>{value}</Text>
    </View>
  );
}

/** Connect flow of one service: what it brings → signing in (live steps) → connected. Also manages a stored connection. */
export function ConnectSheet({
  service, phase, connector, message, busy, onClose, onConnect, onDisconnect, onRefresh, onTry, extra,
}: ConnectSheetProps) {
  const t = useChatTokens();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { animatedIndex, hasStage } = useSheetStageIndexLink();
  const [askDisconnect, setAskDisconnect] = useState(false);
  const name = service.name;
  const working = phase === 'secure' || phase === 'verify' || phase === 'tools';
  const view = working ? 'working' : phase;

  const backdrop = useCallback(
    (props: React.ComponentProps<typeof BottomSheetBackdrop>) => (
      <BottomSheetBackdrop {...props} appearsOnIndex={0} disappearsOnIndex={-1} opacity={hasStage ? 0 : 0.25} pressBehavior="close" />
    ),
    [hasStage],
  );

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
    <StageSheetModal onRequestClose={onClose}>
      <BottomSheet
        index={0}
        animatedIndex={animatedIndex}
        enableDynamicSizing
        enablePanDownToClose
        onClose={onClose}
        detached
        bottomInset={Math.max(8, insets.bottom - 18)}
        topInset={insets.top + 12}
        style={styles.sheet}
        backdropComponent={backdrop}
        backgroundStyle={{ backgroundColor: t.sheetBackground, borderRadius: 40 }}
        handleIndicatorStyle={[styles.handle, { backgroundColor: t.textTertiary }]}
      >
        <BottomSheetScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <ConnectScene service={service} pose={POSE[phase]} accent={colors.primary} />

          <Reveal key={`head-${view}`}>
            <Text accessibilityRole="header" style={[styles.title, { color: t.textPrimary }]}>{head.title}</Text>
            <Text style={[styles.sub, { color: t.textSecondary }]}>{head.sub}</Text>
          </Reveal>

          <View style={styles.body}>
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
                <StageCard phase={phase} service={service} accent={colors.primary} t={t} />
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
          </View>
        </BottomSheetScrollView>
        <GlassCircleButton tone="grey" size={38} accessibilityLabel="Schließen" onPress={onClose} style={styles.close}>
          <Feather name="x" size={18} color={t.icon} />
        </GlassCircleButton>
      </BottomSheet>
    </StageSheetModal>
  );
}

const styles = StyleSheet.create({
  sheet: { marginHorizontal: 9 },
  handle: { width: 36, height: 5, opacity: 0.5 },
  close: { position: 'absolute', top: -4, right: 18 },
  content: { paddingHorizontal: 22, paddingTop: 10, paddingBottom: 22 },
  title: { fontFamily: fontFamily.heading, fontSize: 27, lineHeight: 33, letterSpacing: -0.4, textAlign: 'center', marginTop: 4 },
  sub: { fontFamily: chatFont.regular, fontSize: 16, lineHeight: 22, textAlign: 'center', marginTop: 5, marginHorizontal: 6 },
  // Keeps the sheet from jumping between the short and the long steps.
  body: { marginTop: 22, minHeight: 250 },
  card: { borderWidth: 1, borderRadius: 24, paddingHorizontal: 16 },
  stageCard: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 80, overflow: 'hidden' },
  stageTextBox: { flex: 1, minWidth: 0 },
  stageTitle: { fontFamily: chatFont.medium, fontSize: 16, lineHeight: 21 },
  stageSub: { fontFamily: chatFont.regular, fontSize: 14, lineHeight: 19, marginTop: 1 },
  steps: { gap: 7 },
  step: { width: 6, height: 6, borderRadius: 3 },
  canRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 10 },
  canText: { flex: 1, fontFamily: chatFont.medium, fontSize: 16, lineHeight: 21 },
  trust: { marginTop: 20, marginHorizontal: 4, gap: 12 },
  trustRow: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  trustIcon: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  trustText: { flex: 1, fontFamily: chatFont.regular, fontSize: 15, lineHeight: 20 },
  cta: { marginTop: 24, height: 50, borderRadius: 25 },
  textButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  textButtonLabel: { fontFamily: chatFont.medium, fontSize: 16 },
  accountRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  accountName: { flex: 1, fontFamily: chatFont.medium, fontSize: 16 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 26, borderRadius: 13, paddingHorizontal: 10 },
  badgeDot: { width: 6, height: 6, borderRadius: 3 },
  badgeText: { fontFamily: chatFont.medium, fontSize: 13 },
  detailRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 46, borderTopWidth: StyleSheet.hairlineWidth },
  detailLabel: { fontFamily: chatFont.regular, fontSize: 15 },
  detailValue: { fontFamily: chatFont.medium, fontSize: 15, flexShrink: 1, textAlign: 'right' },
  extra: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 20, paddingHorizontal: 16, minHeight: 50, paddingVertical: 12, marginTop: 12 },
  extraText: { flex: 1, fontFamily: chatFont.medium, fontSize: 15, lineHeight: 20 },
});
