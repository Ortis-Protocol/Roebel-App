/**
 * Dish detail as a tall bottom sheet over the restaurant page. It lives in its own transparent
 * Modal window, so the app-wide SheetStage shrinks, rounds and dims the page behind it (the iOS
 * page-sheet depth) on both platforms, and follows the finger while the sheet is dragged.
 *
 * Drag down to close: from anywhere while the content is scrolled to the top, or continuing a
 * scroll that reaches the top. Android back and a tap on the strip above the sheet also close.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  runOnJS,
  scrollTo,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import GlassIconButton from '@/components/GlassIconButton';
import InlineErrorBoundary from '@/components/InlineErrorBoundary';
import { SHEET_CLOSE_TIMING, SHEET_OPEN_TIMING, useSheetStageLink } from '@/components/ui/SheetStage';
import MenuItemDetailBody, { type MenuItemPreview } from './MenuItemDetailBody';

const TOP_GAP = 10;
const DISMISS_DISTANCE = 120;
const DISMISS_VELOCITY = 700;

export default function MenuItemSheet({
  item,
  onClose,
  onOpenItem,
}: {
  /** Dish to show; null = closed. */
  item: MenuItemPreview | null;
  onClose: () => void;
  /** Swap the sheet to another dish ("often ordered together"). */
  onOpenItem: (item: MenuItemPreview) => void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const sheetHeight = screenHeight - insets.top - TOP_GAP;

  // The page passes fresh closures each render; gestures read the latest through a ref.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const requestClose = useCallback(() => onCloseRef.current(), []);

  const visible = !!item;
  // Keep the last dish on screen while the sheet slides out.
  const [shown, setShown] = useState<MenuItemPreview | null>(item);
  if (item && item !== shown) setShown(item);
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);

  // 0 closed → 1 open; follows the finger and drives the SheetStage behind.
  const progress = useSharedValue(0);
  useSheetStageLink(progress, mounted);

  const unmount = useCallback(() => {
    setMounted(false);
    setShown(null);
  }, []);

  useEffect(() => {
    if (visible) progress.set(withTiming(1, SHEET_OPEN_TIMING));
    else if (mounted)
      progress.set(
        withTiming(0, SHEET_CLOSE_TIMING, (finished) => {
          if (finished) runOnJS(unmount)();
        }),
      );
    // `mounted` is read, not tracked: only `visible` drives the animation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, progress]);

  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollY = useSharedValue(0);
  // Finger position at which the content reached its top (null = still scrolling content).
  const anchor = useSharedValue<number | null>(null);

  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollY.set(e.contentOffset.y);
    },
  });

  // Scroll to the top whenever the dish changes.
  const shownId = shown?.id;
  useEffect(() => {
    if (shownId) scrollTo(scrollRef, 0, 0, false);
  }, [shownId, scrollRef]);

  const gestures = useMemo(() => {
    const native = Gesture.Native();
    const pan = Gesture.Pan()
      .simultaneousWithExternalGesture(native)
      .activeOffsetY([-10, 10])
      .failOffsetX([-20, 20])
      .onStart(() => {
        anchor.set(scrollY.get() <= 0 ? 0 : null);
      })
      .onUpdate((e) => {
        let a = anchor.get();
        if (a === null) {
          if (scrollY.get() > 0 || e.translationY <= 0) return;
          a = e.translationY;
          anchor.set(a);
        }
        const dy = Math.max(0, e.translationY - a);
        progress.set(1 - dy / sheetHeight);
        // Hold the content at its top while the sheet itself moves.
        if (dy > 0) scrollTo(scrollRef, 0, 0, false);
      })
      .onEnd((e) => {
        const a = anchor.get();
        anchor.set(null);
        if (a === null) return;
        const dy = e.translationY - a;
        if (dy > DISMISS_DISTANCE || (dy > 10 && e.velocityY > DISMISS_VELOCITY)) {
          runOnJS(requestClose)();
        } else {
          progress.set(withTiming(1, SHEET_OPEN_TIMING));
        }
      });
    return { native, pan };
  }, [anchor, scrollY, progress, sheetHeight, scrollRef, requestClose]);

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.get()) * sheetHeight }],
  }));

  if (!mounted || !shown) return null;

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <GestureHandlerRootView style={styles.fill}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Schließen" />
        <GestureDetector gesture={gestures.pan}>
          <Animated.View
            style={[
              styles.sheet,
              { height: sheetHeight, backgroundColor: colors.background },
              sheetStyle,
            ]}
          >
            <GestureDetector gesture={gestures.native}>
              <Animated.ScrollView
                ref={scrollRef}
                onScroll={onScroll}
                scrollEventThrottle={16}
                bounces={false}
                overScrollMode="never"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
              >
                <InlineErrorBoundary label="menu-item-sheet">
                  <MenuItemDetailBody key={shown.id} itemId={shown.id} preview={shown} onOpenItem={onOpenItem} />
                </InlineErrorBoundary>
              </Animated.ScrollView>
            </GestureDetector>

            <View pointerEvents="none" style={styles.grabber} />
            <View pointerEvents="box-none" style={styles.closeWrap}>
              <GlassIconButton onPress={onClose} accessibilityLabel="Schließen">
                <Ionicons name="close" size={26} color={colors.textPrimary} />
              </GlassIconButton>
            </View>
          </Animated.View>
        </GestureDetector>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    overflow: 'hidden',
  },
  grabber: {
    position: 'absolute',
    top: 8,
    alignSelf: 'center',
    width: 40,
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.85)',
  },
  closeWrap: { position: 'absolute', top: 16, left: 16 },
});
