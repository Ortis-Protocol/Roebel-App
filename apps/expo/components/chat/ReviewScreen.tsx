import React, { useState } from 'react';
import { Keyboard, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/context/ThemeContext';
import { imageFade } from '@/lib/image-fade';
import { reviewContent, reviewCopy } from '@/lib/chat/review';
import type { ApprovalPart } from './ApprovalCard';
import { ShimmerLine } from './Shimmer';
import { SubmissionWave, type WaveSource } from './SubmissionWave';
import { chatFont, useChatTokens } from './tokens';

export type ReviewScreenProps = {
  visible: boolean;
  part: ApprovalPart;
  /** Why the last attempt did not go through. */
  error?: string | null;
  /** An answer is still being written: nothing can be sent yet. */
  disabled?: boolean;
  onSubmit: (opts: { alwaysAllow: boolean }) => Promise<unknown>;
  /** The person wants something different; the agent comes back with a new version. */
  onChange: (changes: string) => void;
  onClose: () => void;
};

/**
 * The last look before a submission goes out, on a page of its own: what will be sent as one card,
 * one black button and a way to ask for changes. The wave runs over the page when it went through.
 */
export function ReviewScreen({ visible, part, error, disabled, onSubmit, onChange, onClose }: ReviewScreenProps) {
  const t = useChatTokens();
  const { isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [submitting, setSubmitting] = useState(false);
  const [alwaysAllow, setAlwaysAllow] = useState(false);
  const [editing, setEditing] = useState(false);
  const [changes, setChanges] = useState('');
  // The wave's inner view grows with its content; a fixed height keeps the button on screen.
  const [pageHeight, setPageHeight] = useState<number>();
  const [footerY, setFooterY] = useState(0);
  const [button, setButton] = useState<WaveSource | null>(null);

  const keyboard = useReanimatedKeyboardAnimation();
  const lift = useAnimatedStyle(() => ({ paddingBottom: Math.max(0, -keyboard.height.get()) }));

  const copy = reviewCopy(part);
  const content = reviewContent(part);
  const { status } = part;
  const done = status === 'executed';
  const open = status === 'pending';
  const busy = !done && (status === 'approved' || (submitting && open));
  const page = isDark ? t.background : '#F6F4F0';
  const canAlwaysAllow = open && part.canAlwaysAllow && part.risk !== 'money';

  const headline = done ? copy.done : status === 'failed' ? 'Das hat nicht geklappt' : copy.headline;
  const hint = done
    ? part.resultNote
    : status === 'failed'
      ? (part.resultNote ?? 'Bitte versuche es noch einmal.')
      : 'Schau noch einmal drüber. Erst wenn du bestätigst, geht es raus.';

  const submit = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setSubmitting(true);
    try {
      await onSubmit({ alwaysAllow: canAlwaysAllow && alwaysAllow });
    } finally {
      setSubmitting(false);
    }
  };

  const wish = changes.trim();
  const sendChanges = () => {
    if (!wish || disabled) return;
    Keyboard.dismiss();
    onChange(wish);
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={styles.page} onLayout={(e) => setPageHeight(e.nativeEvent.layout.height)}>
      <SubmissionWave
        play={done}
        scale={1}
        source={button ? { ...button, y: button.y + footerY } : null}
        style={[styles.page, { backgroundColor: page }]}
      >
        <Animated.View style={[{ height: pageHeight }, lift]}>
          <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Schließen"
              hitSlop={8}
              onPress={onClose}
              style={({ pressed }) => [styles.close, { backgroundColor: t.surface, opacity: pressed ? 0.6 : 1 }]}
            >
              <Feather name="x" size={22} color={t.icon} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.page}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text accessibilityRole="header" style={[styles.headline, { color: t.textPrimary }]}>
              {headline}
            </Text>
            {hint ? <Text style={[styles.hint, { color: t.textSecondary }]}>{hint}</Text> : null}

            <View style={[styles.card, { backgroundColor: t.surface, borderColor: t.optionBorder }]}>
              {content.imageUrl ? (
                <Image
                  source={{ uri: content.imageUrl }}
                  style={styles.image}
                  contentFit="cover"
                  transition={imageFade(150)}
                />
              ) : null}
              <View
                style={[
                  styles.pill,
                  { backgroundColor: content.imageUrl ? t.surface : t.chipBackground },
                  content.imageUrl ? styles.pillOnImage : null,
                ]}
              >
                <View style={[styles.dot, { backgroundColor: done ? t.check : t.textTertiary }]} />
                <Text style={[styles.pillText, { color: t.textPrimary }]}>
                  {done ? copy.doneLabel : 'Noch nicht gesendet'}
                </Text>
              </View>

              {content.title ? <Text style={[styles.title, { color: t.textPrimary }]}>{content.title}</Text> : null}
              {content.subtitle ? (
                <Text style={[styles.subtitle, { color: t.textSecondary }]}>{content.subtitle}</Text>
              ) : null}
              {content.body ? <Text style={[styles.body, { color: t.textPrimary }]}>{content.body}</Text> : null}
              {content.rows.map((row, i) => (
                <View key={`${row.label}-${i}`} style={[styles.row, { borderTopColor: t.separator }]}>
                  <Text style={[styles.rowLabel, { color: t.textSecondary }]}>{row.label}</Text>
                  <Text style={[styles.rowValue, { color: t.textPrimary }]}>{row.value}</Text>
                </View>
              ))}
            </View>

            {canAlwaysAllow && !editing ? (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: alwaysAllow }}
                hitSlop={6}
                onPress={() => setAlwaysAllow((v) => !v)}
                style={styles.always}
              >
                <Feather name={alwaysAllow ? 'check-square' : 'square'} size={18} color={t.textSecondary} />
                <Text style={[styles.alwaysText, { color: t.textSecondary }]}>Künftig ohne Nachfrage erlauben</Text>
              </Pressable>
            ) : null}
          </ScrollView>

          <View
            onLayout={(e) => setFooterY(e.nativeEvent.layout.y)}
            style={[styles.footer, { paddingBottom: editing ? 12 : insets.bottom + 16 }]}
          >
            {error && open ? (
              <Text accessibilityLiveRegion="polite" style={[styles.error, { color: t.recordingRed }]}>
                {error}
              </Text>
            ) : null}
            {editing && open ? (
              <>
                <TextInput
                  autoFocus
                  multiline
                  maxLength={1000}
                  value={changes}
                  onChangeText={setChanges}
                  placeholder="Was soll anders sein? Zum Beispiel: Beginn erst um 20 Uhr"
                  placeholderTextColor={t.placeholder}
                  style={[styles.input, { backgroundColor: t.surface, borderColor: t.optionBorder, color: t.textPrimary }]}
                />
                <MainButton label="Änderung übernehmen" disabled={!wish || !!disabled} onPress={sendChanges} />
                <TextButton label="Zurück" onPress={() => setEditing(false)} />
              </>
            ) : open || busy ? (
              <>
                <View onLayout={(e) => {
                  const { x, y, width, height } = e.nativeEvent.layout;
                  setButton({ x, y, w: width, h: height });
                }}>
                  <MainButton label={busy ? copy.busy : copy.cta} busy={busy} disabled={busy || !!disabled} onPress={submit} />
                </View>
                <TextButton label="Etwas ändern" disabled={busy || !!disabled} onPress={() => setEditing(true)} />
              </>
            ) : (
              <MainButton label="Fertig" onPress={onClose} />
            )}
          </View>
        </Animated.View>
      </SubmissionWave>
      </View>
    </Modal>
  );
}

function MainButton({ label, busy, disabled, onPress }: { label: string; busy?: boolean; disabled?: boolean; onPress: () => void }) {
  const t = useChatTokens();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.main,
        { backgroundColor: disabled && !busy ? t.disabledButton : t.primaryButton, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      {busy ? (
        <ShimmerLine label={label} inverse color={t.primaryButtonText} textStyle={styles.mainText} />
      ) : (
        <Text style={[styles.mainText, { color: t.primaryButtonText }]}>{label}</Text>
      )}
    </Pressable>
  );
}

function TextButton({ label, disabled, onPress }: { label: string; disabled?: boolean; onPress: () => void }) {
  const t = useChatTokens();
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={styles.second}>
      <Text style={[styles.secondText, { color: disabled ? t.textTertiary : t.textPrimary }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  top: { paddingHorizontal: 18, alignItems: 'flex-end' },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 20 },
  headline: { fontFamily: chatFont.semiBold, fontSize: 30, lineHeight: 36, letterSpacing: -0.6, textAlign: 'center' },
  hint: { fontFamily: chatFont.regular, fontSize: 16, lineHeight: 22, textAlign: 'center', marginTop: 10, paddingHorizontal: 8 },
  card: { marginTop: 28, borderRadius: 28, borderWidth: 1, padding: 16 },
  image: { width: '100%', aspectRatio: 4 / 3, borderRadius: 18, marginBottom: 16 },
  pill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    height: 30,
    borderRadius: 15,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  pillOnImage: { position: 'absolute', top: 28, left: 28, marginBottom: 0 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pillText: { fontFamily: chatFont.medium, fontSize: 13 },
  title: { fontFamily: chatFont.semiBold, fontSize: 22, lineHeight: 28, letterSpacing: -0.3 },
  subtitle: { fontFamily: chatFont.regular, fontSize: 16, lineHeight: 22, marginTop: 2 },
  body: { fontFamily: chatFont.regular, fontSize: 16, lineHeight: 23, marginTop: 10, marginBottom: 4 },
  row: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 12, paddingTop: 12, gap: 2 },
  rowLabel: { fontFamily: chatFont.medium, fontSize: 13, lineHeight: 17 },
  rowValue: { fontFamily: chatFont.regular, fontSize: 16, lineHeight: 22 },
  always: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: 8, marginTop: 18 },
  alwaysText: { fontFamily: chatFont.regular, fontSize: 14 },
  footer: { paddingHorizontal: 24, paddingTop: 12, gap: 6 },
  error: { fontFamily: chatFont.medium, fontSize: 14, lineHeight: 19, textAlign: 'center', marginBottom: 6 },
  input: {
    fontFamily: chatFont.regular,
    fontSize: 16,
    lineHeight: 22,
    minHeight: 84,
    maxHeight: 160,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    textAlignVertical: 'top',
    marginBottom: 6,
  },
  main: { height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  mainText: { fontFamily: chatFont.semiBold, fontSize: 17 },
  second: { height: 44, alignItems: 'center', justifyContent: 'center' },
  secondText: { fontFamily: chatFont.medium, fontSize: 16 },
});

export default ReviewScreen;
