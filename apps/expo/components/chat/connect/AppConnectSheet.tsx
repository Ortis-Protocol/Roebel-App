import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BottomSheetTextInput } from '@gorhom/bottom-sheet';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Clipboard from 'expo-clipboard';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { customService } from '@/lib/chat/connector-catalog';
import { hostOf, parseConnectUri } from '@/lib/nostr/app-keys/connect';
import { formatDay, kindLabels } from '@/lib/nostr/app-keys/grants';
import { BlackPillButton } from '../BlackPillButton';
import { chatFont, useChatTokens } from '../tokens';
import { ConnectFrame, DetailRow, Reveal, StageCard, TrustRow, connectStyles } from './ConnectFrame';
import { SCENE_LOGO, type ScenePose } from './ConnectScene';
import { ServiceLogo } from './ServiceLogo';

type AppConnectPhase = 'intro' | 'waiting' | 'decide' | 'saving' | 'done' | 'error';

export interface AppConnectState {
  phase: AppConnectPhase;
  name?: string;
  url?: string;
  /** What the app asks for, from 'decide' on. */
  kinds?: number[];
  until?: number;
  /** Why it failed, or what was wrong with the link. */
  message?: string | null;
}

const BARCODE_SETTINGS: { barcodeTypes: 'qr'[] } = { barcodeTypes: ['qr'] };
const STEPS = ['waiting', 'saving'] as const;
const POSE: Record<AppConnectPhase, ScenePose> = {
  intro: 'link', waiting: 'orbit', decide: 'link', saving: 'orbit', done: 'done', error: 'broken',
};

/** Connects another app to Ortis (OSP-16): its link → what it may do → allowed. Same sheet as the services. */
export function AppConnectSheet({ state, onClose, onConnect, onDecide, onRetry }: {
  state: AppConnectState;
  onClose: () => void;
  onConnect: (link: string) => void;
  onDecide: (yes: boolean) => void;
  onRetry: () => void;
}) {
  const t = useChatTokens();
  const { colors } = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const [link, setLink] = useState('');
  const [scanning, setScanning] = useState(false);
  const [wrongCode, setWrongCode] = useState(false);
  const { phase, message } = state;
  const name = state.name ?? 'Die App';
  const host = hostOf(state.url);

  const head = {
    intro: {
      title: 'App verbinden',
      sub: message || 'Die andere App zeigt dir einen Link oder einen QR-Code. Danach siehst du, was sie darf, und entscheidest.',
    },
    waiting: { title: state.name ? `${name} wird verbunden` : 'App wird verbunden', sub: 'Lass die andere App so lange offen.' },
    decide: { title: `${state.name ?? 'Eine App'} möchte in deinem Namen schreiben`, sub: host ?? 'Die App nennt keine Website.' },
    saving: { title: state.name ? `${name} wird verbunden` : 'App wird verbunden', sub: 'Das dauert meist nur ein paar Sekunden.' },
    done: { title: `${name} ist verbunden`, sub: 'Es kann ein paar Minuten dauern, bis die App schreiben kann.' },
    error: { title: 'Nicht verbunden', sub: message || `${name} konnte nicht verbunden werden.` },
  }[phase];

  const logo = state.name ? (
    <ServiceLogo service={customService(state.name, state.url ?? '')} size={SCENE_LOGO} />
  ) : (
    <View style={[styles.unknown, { backgroundColor: t.closeCircle, borderColor: t.separator }]}>
      <Feather name="grid" size={26} color={t.textSecondary} />
    </View>
  );

  const textButton = (label: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={6} style={({ pressed }) => [connectStyles.textButton, { opacity: pressed ? 0.5 : 1 }]}>
      <Text style={[connectStyles.textButtonLabel, { color: t.textSecondary }]}>{label}</Text>
    </Pressable>
  );

  const paste = () => {
    Clipboard.getStringAsync().then((value) => setLink(value.trim())).catch(() => {});
  };

  const rights = (
    <View style={[connectStyles.card, { borderColor: t.separator }]}>
      {kindLabels(state.kinds ?? []).map((label, i) => (
        <View key={label} style={[connectStyles.canRow, i > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.separator } : null]}>
          <Feather name="check" size={17} color={t.check} />
          <Text style={[connectStyles.canText, { color: t.textPrimary }]}>{label}</Text>
        </View>
      ))}
      {state.until ? <DetailRow t={t} label="Gültig bis" value={formatDay(state.until)} /> : null}
    </View>
  );

  return (
    <ConnectFrame logo={logo} pose={POSE[phase]} view={phase} title={head.title} sub={head.sub} hasInput onClose={onClose}>
      {phase === 'intro' ? (
        <Reveal key="intro" index={1}>
          {scanning ? (
            <>
              {permission?.granted ? (
                <View style={styles.camera}>
                  <CameraView
                    style={StyleSheet.absoluteFill}
                    facing="back"
                    barcodeScannerSettings={BARCODE_SETTINGS}
                    onBarcodeScanned={({ data }) => {
                      if (parseConnectUri(data)) {
                        setScanning(false);
                        onConnect(data);
                      } else setWrongCode(true);
                    }}
                  />
                </View>
              ) : (
                <BlackPillButton label="Kamera erlauben" onPress={() => void requestPermission().catch(() => undefined)} style={connectStyles.cta} />
              )}
              {wrongCode ? (
                <Text accessibilityLiveRegion="polite" style={[styles.hint, { color: t.recordingRed }]}>Das ist kein Verbindungscode einer App.</Text>
              ) : null}
              {textButton('Link einfügen statt scannen', () => setScanning(false))}
            </>
          ) : (
            <>
              <BottomSheetTextInput
                value={link}
                onChangeText={setLink}
                placeholder="nostrconnect://…"
                placeholderTextColor={t.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
                multiline
                style={[styles.input, { color: t.textPrimary, borderColor: t.separator }]}
                accessibilityLabel="Verbindungslink der App"
              />
              {textButton('Aus der Zwischenablage einfügen', paste)}
              <BlackPillButton
                label="Verbinden"
                variant={link.trim() ? 'primary' : 'disabled'}
                onPress={() => onConnect(link)}
                style={styles.connect}
              />
              {textButton('QR-Code scannen', () => { setWrongCode(false); setScanning(true); })}
            </>
          )}
        </Reveal>
      ) : null}

      {phase === 'waiting' || phase === 'saving' ? (
        <Reveal key="working" index={1}>
          <StageCard
            step={phase}
            steps={STEPS}
            title={phase === 'waiting' ? 'Warte auf die Anfrage der App' : 'Erlaubnis wird gespeichert'}
            sub={phase === 'waiting' ? 'Danach entscheidest du' : 'Gleich fertig'}
            accent={colors.primary}
            t={t}
          />
          {phase === 'waiting' ? textButton('Abbrechen', onClose) : null}
        </Reveal>
      ) : null}

      {phase === 'decide' ? (
        <Reveal key="decide" index={1}>
          {rights}
          <View style={connectStyles.trust}>
            <TrustRow t={t} icon="lock" text="Die App bekommt nicht deinen Schlüssel" />
            <TrustRow t={t} icon="shield" text="Sie kann dein Profil nicht ändern, nichts von dir löschen und nicht abstimmen" />
            <TrustRow t={t} icon="rotate-ccw" text="Du kannst sie jederzeit beenden" />
          </View>
          <BlackPillButton label="Erlauben" onPress={() => onDecide(true)} style={connectStyles.cta} />
          {textButton('Ablehnen', () => onDecide(false))}
        </Reveal>
      ) : null}

      {phase === 'done' ? (
        <Reveal key="done" index={2}>
          {rights}
          <BlackPillButton label="Fertig" onPress={onClose} style={connectStyles.cta} />
        </Reveal>
      ) : null}

      {phase === 'error' ? (
        <Reveal key="error" index={1}>
          <BlackPillButton label="Noch einmal versuchen" onPress={onRetry} style={connectStyles.cta} />
        </Reveal>
      ) : null}
    </ConnectFrame>
  );
}

const styles = StyleSheet.create({
  unknown: {
    width: SCENE_LOGO, height: SCENE_LOGO, borderRadius: SCENE_LOGO / 2, borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center', justifyContent: 'center',
  },
  input: { borderWidth: 1, borderRadius: 20, padding: 16, minHeight: 96, maxHeight: 150, fontFamily: chatFont.regular, fontSize: 15, textAlignVertical: 'top' },
  connect: { marginTop: 8, height: 50, borderRadius: 25 },
  camera: { height: 260, borderRadius: 24, overflow: 'hidden', backgroundColor: '#000000' },
  hint: { fontFamily: chatFont.regular, fontSize: 14, lineHeight: 19, textAlign: 'center', marginTop: 12 },
});
