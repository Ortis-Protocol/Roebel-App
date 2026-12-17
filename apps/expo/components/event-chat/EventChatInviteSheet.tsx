import React, { useCallback, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import BottomSheet, { BottomSheetBackdrop, BottomSheetView } from '@gorhom/bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { StageSheetModal } from '@/components/chat/StageSheetModal';
import { BlackPillButton } from '@/components/chat/BlackPillButton';
import { chatFont, useChatTokens } from '@/components/chat/tokens';
import { useSheetStageIndexLink } from '@/components/ui/SheetStage';
import { PRIVACY_NOTE } from './copy';

/** After "Interessiert": invites into the event chat. Nobody is added without tapping the button. */
export default function EventChatInviteSheet({ onClose, onJoin }: { onClose: () => void; onJoin: () => void }) {
  const t = useChatTokens();
  const insets = useSafeAreaInsets();
  const sheetRef = useRef<BottomSheet>(null);
  const joining = useRef(false);
  const { animatedIndex, hasStage } = useSheetStageIndexLink();
  const backdrop = useCallback(
    (props: React.ComponentProps<typeof BottomSheetBackdrop>) => (
      <BottomSheetBackdrop {...props} appearsOnIndex={0} disappearsOnIndex={-1} opacity={hasStage ? 0 : 0.35} pressBehavior="close" />
    ),
    [hasStage],
  );

  return (
    <StageSheetModal onRequestClose={() => sheetRef.current?.close()}>
      <BottomSheet
        ref={sheetRef}
        index={0}
        animatedIndex={animatedIndex}
        enableDynamicSizing
        enablePanDownToClose
        onClose={() => {
          onClose();
          // Navigate once the sheet's window is gone; iOS cannot push under an open one.
          if (joining.current) onJoin();
        }}
        backdropComponent={backdrop}
        backgroundStyle={{ backgroundColor: t.sheetBackground, borderRadius: 36 }}
        handleIndicatorStyle={{ backgroundColor: t.textTertiary, width: 40 }}
      >
        <BottomSheetView style={[styles.content, { paddingBottom: insets.bottom + 16 }]}>
          <Pressable style={styles.close} hitSlop={14} onPress={() => sheetRef.current?.close()} accessibilityRole="button" accessibilityLabel="Schließen">
            <Feather name="x" size={24} color={t.icon} />
          </Pressable>
          <View style={styles.scene} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <View style={[styles.bubble, styles.left, { backgroundColor: t.bubbleBot }]}>
              <Text style={[styles.bubbleText, { color: t.bubbleBotText }]}>Wer kommt mit? 👋</Text>
            </View>
            <View style={[styles.bubble, styles.right, { backgroundColor: t.bubbleUser }]}>
              <Text style={[styles.bubbleText, { color: t.bubbleUserText }]}>Ich! Wo treffen wir uns?</Text>
            </View>
            <View style={[styles.bubble, styles.left, { backgroundColor: t.bubbleBot }]}>
              <Text style={[styles.bubbleText, { color: t.bubbleBotText }]}>Am Eingang 🎉</Text>
            </View>
          </View>
          <Text style={[styles.title, { color: t.textPrimary }]} accessibilityRole="header">Komm in den Event-Chat</Text>
          <Text style={[styles.text, { color: t.textSecondary }]}>
            Stell Fragen, verabrede dich mit anderen und teile danach deine Fotos. {PRIVACY_NOTE}
          </Text>
          <BlackPillButton
            label="Event-Chat beitreten"
            style={styles.cta}
            onPress={() => {
              joining.current = true;
              sheetRef.current?.close();
            }}
          />
        </BottomSheetView>
      </BottomSheet>
    </StageSheetModal>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 22 },
  close: { alignSelf: 'flex-end' },
  scene: { gap: 8, paddingHorizontal: 12, paddingBottom: 24 },
  bubble: { borderRadius: 22, borderCurve: 'continuous', paddingHorizontal: 14, paddingVertical: 10 },
  left: { alignSelf: 'flex-start' },
  right: { alignSelf: 'flex-end' },
  bubbleText: { fontFamily: chatFont.regular, fontSize: 16 },
  title: { fontFamily: chatFont.bold, fontSize: 26, letterSpacing: -0.4 },
  text: { fontFamily: chatFont.regular, fontSize: 16, lineHeight: 22, marginTop: 8 },
  cta: { marginTop: 22 },
});
