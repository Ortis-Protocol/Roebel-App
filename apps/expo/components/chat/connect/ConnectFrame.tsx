import React, { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import BottomSheet, { BottomSheetBackdrop, BottomSheetScrollView } from '@gorhom/bottom-sheet';
import Animated, { Easing, FadeIn, FadeInDown, FadeOut, FadeOutUp, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { fontFamily } from '@/constants/theme';
import { useSheetStageIndexLink } from '@/components/ui/SheetStage';
import { GlassCircleButton } from '../GlassCircleButton';
import { StageSheetModal } from '../StageSheetModal';
import { chatFont, useChatTokens, type ChatTokens } from '../tokens';
import { ConnectScene, type ScenePose } from './ConnectScene';
import { ProgressRing } from './ProgressRing';

const KEYBOARD = { keyboardBehavior: 'interactive', keyboardBlurBehavior: 'restore', android_keyboardInputMode: 'adjustResize' } as const;
const EASE = Easing.out(Easing.quad);

/** Fades a block in slightly after the one above it; plain fade under reduced motion. */
export function Reveal({ index = 0, children }: { index?: number; children: React.ReactNode }) {
  const reduce = useReducedMotion();
  const entering = reduce
    ? FadeIn.duration(200)
    : FadeInDown.duration(300).delay(index * 100).easing(EASE).withInitialValues({ opacity: 0, transform: [{ translateY: 12 }] });
  return <Animated.View entering={entering}>{children}</Animated.View>;
}

export function TrustRow({ icon, text, t }: { icon: keyof typeof Feather.glyphMap; text: string; t: ChatTokens }) {
  return (
    <View style={connectStyles.trustRow}>
      <View style={[connectStyles.trustIcon, { backgroundColor: t.closeCircle }]}>
        <Feather name={icon} size={15} color={t.textSecondary} />
      </View>
      <Text style={[connectStyles.trustText, { color: t.textSecondary }]}>{text}</Text>
    </View>
  );
}

/** The running step: spinner, what happens now, and one dot per step. */
export function StageCard({ step, steps, title, sub, accent, t }: {
  step: string; steps: readonly string[]; title: string; sub: string; accent: string; t: ChatTokens;
}) {
  const reduce = useReducedMotion();
  return (
    <View style={[connectStyles.card, connectStyles.stageCard, { borderColor: t.separator }]} accessible accessibilityLiveRegion="polite" accessibilityLabel={`${title}. ${sub}`}>
      <ProgressRing size={28} stroke={2.5} color={accent} track={t.separator} value={0.4} spinning />
      <View style={connectStyles.stageTextBox}>
        <Animated.View
          key={step}
          entering={reduce ? FadeIn.duration(200) : FadeInDown.duration(300).delay(90).easing(EASE).withInitialValues({ opacity: 0, transform: [{ translateY: 10 }] })}
          exiting={reduce ? FadeOut.duration(120) : FadeOutUp.duration(150).easing(EASE)}
        >
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={[connectStyles.stageTitle, { color: t.textPrimary }]}>
            {title}
          </Text>
          <Text numberOfLines={1} style={[connectStyles.stageSub, { color: t.textSecondary }]}>
            {sub}
          </Text>
        </Animated.View>
      </View>
      <View style={connectStyles.steps}>
        {steps.map((s) => (
          <View key={s} style={[connectStyles.step, { backgroundColor: s === step ? accent : t.separator }]} />
        ))}
      </View>
    </View>
  );
}

export function DetailRow({ label, value, t }: { label: string; value: string; t: ChatTokens }) {
  return (
    <View style={[connectStyles.detailRow, { borderTopColor: t.separator }]}>
      <Text style={[connectStyles.detailLabel, { color: t.textSecondary }]}>{label}</Text>
      <Text style={[connectStyles.detailValue, { color: t.textPrimary }]}>{value}</Text>
    </View>
  );
}

/** The sheet every connect flow runs in: the two logos on top, a headline per view, then the view itself. */
export function ConnectFrame({ logo, pose, view, title, sub, hasInput, onClose, children }: {
  /** The other side, drawn at SCENE_LOGO size. */
  logo: React.ReactNode;
  pose: ScenePose;
  /** Changes when the headline should animate in again. */
  view: string;
  title: string;
  sub: string;
  /** The view has a text field: the sheet moves with the keyboard. */
  hasInput?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const t = useChatTokens();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { animatedIndex, hasStage } = useSheetStageIndexLink();

  const backdrop = useCallback(
    (props: React.ComponentProps<typeof BottomSheetBackdrop>) => (
      <BottomSheetBackdrop {...props} appearsOnIndex={0} disappearsOnIndex={-1} opacity={hasStage ? 0 : 0.25} pressBehavior="close" />
    ),
    [hasStage],
  );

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
        style={connectStyles.sheet}
        backdropComponent={backdrop}
        {...(hasInput ? KEYBOARD : null)}
        backgroundStyle={{ backgroundColor: t.sheetBackground, borderRadius: 40 }}
        handleIndicatorStyle={[connectStyles.handle, { backgroundColor: t.textTertiary }]}
      >
        <BottomSheetScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={connectStyles.content} showsVerticalScrollIndicator={false}>
          <ConnectScene logo={logo} pose={pose} accent={colors.primary} />

          <Reveal key={`head-${view}`}>
            <Text accessibilityRole="header" style={[connectStyles.title, { color: t.textPrimary }]}>{title}</Text>
            <Text style={[connectStyles.sub, { color: t.textSecondary }]}>{sub}</Text>
          </Reveal>

          <View style={connectStyles.body}>
            {children}
          </View>
        </BottomSheetScrollView>
        <GlassCircleButton tone="grey" size={38} accessibilityLabel="Schließen" onPress={onClose} style={connectStyles.close}>
          <Feather name="x" size={18} color={t.icon} />
        </GlassCircleButton>
      </BottomSheet>
    </StageSheetModal>
  );
}

export const connectStyles = StyleSheet.create({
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
