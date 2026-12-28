/**
 * DynamicTray — the Family-style multi-step tray.
 *
 * A floating rounded card above the bottom safe area that unfolds from the
 * current screen and keeps the user oriented through a short flow
 * (amount → confirm → done) instead of pushing full screens.
 *
 *  - Auto height: the active step is measured and the card springs (no
 *    bounce, 450 ms) to its height; overflow is clipped during the morph.
 *  - Steps: `useTray()` gives push / pop / replace / dismiss. Forward: the old
 *    step fades + shrinks to 0.98 (150 ms) while the new one slides in from
 *    the right; back reverses the direction. The header title morphs in place.
 *  - Drag to dismiss anywhere on the card: rubber-band resistance upwards,
 *    velocity-aware flick down (> 600 px/s or 35 % of the travel), and a
 *    spring that carries the finger's velocity when it snaps back.
 *  - Depth: writes its 0..1 progress to the SheetStage every frame, so the
 *    page behind shrinks and grows back with the finger.
 *  - Android Back pops a step before it closes; explicit back + close buttons
 *    are the single-pointer alternative to the drag.
 *  - Reduced motion: card and steps cross-fade, nothing travels or scales.
 *
 * Usage:
 *   <DynamicTray visible={open} onClose={() => setOpen(false)} initialStep="amount"
 *     steps={{
 *       amount: { title: "Betrag", render: () => <AmountStep /> },
 *       confirm: { title: "Bestätigen", render: (p) => <ConfirmStep {...p} /> },
 *     }} />
 *   // inside a step: const tray = useTray(); tray.push("confirm", { amount });
 *
 * Keep steps compact (they should fit the screen); long lists belong in a
 * full screen or a BottomDrawer.
 */
import { ContentFrame } from '@/lib/layout/useLayoutClass';
import { sheetWidthFor } from '@/lib/layout/page-width';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  useWindowDimensions,
  Keyboard,
  Modal,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from "react-native";
import Animated, {
  ReduceMotion,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/context/ThemeContext";
import { fontFamily } from "@/constants/theme";
import {
  MOTION_DURATION,
  MOTION_SPRING,
  MOTION_TIMING,
} from "@/constants/motion";
import { haptic } from "@/lib/haptics";
import {
  SHEET_CLOSE_TIMING,
  useSheetStageLink,
} from "@/components/ui/SheetStage";
import { AnimatedIconSwap, AnimatedLabel } from "@/components/ui/Swap";

// ─── Geometry (concentric radii: outer = inner + padding) ───────────────────
export const TRAY_RADIUS = 28;
export const TRAY_PADDING = 16;
/** Radius for buttons / rows inside the tray content. */
export const TRAY_INNER_RADIUS = TRAY_RADIUS - TRAY_PADDING;
const EDGE_GAP = 8;
const HEADER_HEIGHT = 52;
const DISMISS_VELOCITY = 600;
const DISMISS_FRACTION = 0.35;

function rubberBand(distance: number): number {
  "worklet";
  return 40 * (1 - Math.exp(-distance / 120));
}

// ─── Step stack ─────────────────────────────────────────────────────────────

type Params = Record<string, unknown> | undefined;
type Entry = { id: string; params: Params; uid: number };
type StackState = {
  stack: Entry[];
  leaving: Entry | null;
  /** +1 forward (push / replace), -1 back (pop). */
  dir: 1 | -1;
  seq: number;
};
type StackAction =
  | { type: "push"; id: string; params: Params }
  | { type: "replace"; id: string; params: Params }
  | { type: "pop" }
  | { type: "settled"; uid: number }
  | { type: "reset"; id: string; params: Params };

function stackReducer(s: StackState, a: StackAction): StackState {
  switch (a.type) {
    case "push": {
      const entry = { id: a.id, params: a.params, uid: s.seq + 1 };
      return {
        stack: [...s.stack, entry],
        leaving: s.stack[s.stack.length - 1],
        dir: 1,
        seq: s.seq + 1,
      };
    }
    case "replace": {
      const entry = { id: a.id, params: a.params, uid: s.seq + 1 };
      return {
        stack: [...s.stack.slice(0, -1), entry],
        leaving: s.stack[s.stack.length - 1],
        dir: 1,
        seq: s.seq + 1,
      };
    }
    case "pop":
      if (s.stack.length <= 1) return s;
      return {
        ...s,
        stack: s.stack.slice(0, -1),
        leaving: s.stack[s.stack.length - 1],
        dir: -1,
      };
    case "settled":
      return s.leaving?.uid === a.uid ? { ...s, leaving: null } : s;
    case "reset":
      return {
        stack: [{ id: a.id, params: a.params, uid: s.seq + 1 }],
        leaving: null,
        dir: 1,
        seq: s.seq + 1,
      };
  }
}

export type TrayApi = {
  push: (id: string, params?: Record<string, unknown>) => void;
  replace: (id: string, params?: Record<string, unknown>) => void;
  pop: () => void;
  /** Animate out, then call the tray's onClose. */
  dismiss: () => void;
  stepId: string;
  depth: number;
};

const TrayContext = createContext<TrayApi | null>(null);

export function useTray(): TrayApi {
  const ctx = useContext(TrayContext);
  if (!ctx) throw new Error("useTray() must be used inside a DynamicTray step");
  return ctx;
}

export type TrayStep = {
  title?: string;
  render: (params: Record<string, unknown>) => React.ReactNode;
};

export type DynamicTrayProps = {
  visible: boolean;
  onClose: () => void;
  steps: Record<string, TrayStep>;
  initialStep: string;
  initialParams?: Record<string, unknown>;
  /** Hide the drag/close header chrome for a step-less, title-less tray. */
  hideHeader?: boolean;
  /**
   * false while something must not be interrupted (a transfer is running):
   * no drag, no scrim tap, no Back, no close button. Default true.
   */
  dismissible?: boolean;
};

// ─── Tray ───────────────────────────────────────────────────────────────────

export function DynamicTray({
  visible,
  onClose,
  steps,
  initialStep,
  initialParams,
  hideHeader = false,
  dismissible = true,
}: DynamicTrayProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const window = useWindowDimensions();
  const MAX_CONTENT_HEIGHT = window.height * 0.8;
  // Wide windows: the tray stays a phone-sized card, centred (no effect on phones).
  const trayWidth = sheetWidthFor(window.width);

  const progress = useSharedValue(0);
  const stretch = useSharedValue(0);
  const cardHeight = useSharedValue(400);
  const contentHeight = useSharedValue(0);
  const [mounted, setMounted] = useState(visible);
  const measured = useRef(false);
  const pendingOpen = useRef(false);
  const hasStage = useSheetStageLink(progress, mounted);

  const [state, dispatch] = useReducer(stackReducer, {
    stack: [{ id: initialStep, params: initialParams, uid: 0 }],
    leaving: null,
    dir: 1,
    seq: 0,
  });
  const top = state.stack[state.stack.length - 1];
  const depth = state.stack.length;

  if (visible && !mounted) setMounted(true);

  const bottomGap = Math.max(insets.bottom, EDGE_GAP) + EDGE_GAP;

  const open = useCallback(() => {
    if (reducedMotion) {
      progress.set(
        withTiming(1, {
          ...MOTION_TIMING.reduced,
          reduceMotion: ReduceMotion.Never,
        })
      );
    } else {
      progress.set(withSpring(1, MOTION_SPRING.tray));
    }
  }, [progress, reducedMotion]);

  const callOnClose = useCallback(() => onClose(), [onClose]);
  const unmount = useCallback(() => {
    setMounted(false);
    measured.current = false;
    dispatch({ type: "reset", id: initialStep, params: initialParams });
  }, [initialStep, initialParams]);

  const dismiss = useCallback(() => {
    progress.set(
      withTiming(0, SHEET_CLOSE_TIMING, (finished) => {
        if (finished) runOnJS(callOnClose)();
      })
    );
  }, [progress, callOnClose]);

  useEffect(() => {
    if (visible) {
      // A keyboard left open by the screen behind (chat composer) would push
      // the tray up; steps that need one focus their own field.
      Keyboard.dismiss();
      if (measured.current) open();
      else pendingOpen.current = true;
      return undefined;
    }
    if (!mounted) return undefined;
    pendingOpen.current = false;
    progress.set(withTiming(0, SHEET_CLOSE_TIMING, () => runOnJS(unmount)()));
    // Unmount even if the animation is interrupted (app backgrounded).
    const fallback = setTimeout(() => {
      progress.set(0);
      unmount();
    }, SHEET_CLOSE_TIMING.duration + 400);
    return () => clearTimeout(fallback);
    // `mounted` is read, not tracked: only `visible` drives the animation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Height of the active step → spring the content box to it.
  const onStepLayout = useCallback(
    (h: number) => {
      const target = Math.min(h, MAX_CONTENT_HEIGHT);
      if (!measured.current || reducedMotion) {
        contentHeight.set(target);
      } else {
        contentHeight.set(withSpring(target, MOTION_SPRING.tray));
      }
      if (!measured.current) {
        measured.current = true;
        if (pendingOpen.current) {
          pendingOpen.current = false;
          // Give the card one frame to lay out at its real height.
          requestAnimationFrame(open);
        }
      }
    },
    [contentHeight, open, reducedMotion, MAX_CONTENT_HEIGHT]
  );

  const api = useMemo<TrayApi>(
    () => ({
      push: (id, params) => {
        haptic.light();
        dispatch({ type: "push", id, params });
      },
      replace: (id, params) => dispatch({ type: "replace", id, params }),
      pop: () => {
        haptic.light();
        dispatch({ type: "pop" });
      },
      dismiss,
      stepId: top.id,
      depth,
    }),
    [dismiss, top.id, depth]
  );

  const onBack = useCallback(() => {
    if (!dismissible) return;
    if (depth > 1) api.pop();
    else dismiss();
  }, [api, depth, dismiss, dismissible]);

  // ── Drag ──
  const pan = useMemo(
    () =>
      Gesture.Pan()
        .enabled(dismissible)
        .activeOffsetY([-8, 8])
        .failOffsetX([-16, 16])
        .onUpdate((e) => {
          const travel = cardHeight.get() + bottomGap;
          if (e.translationY >= 0) {
            stretch.set(0);
            const p = 1 - e.translationY / travel;
            progress.set(p < 0 ? 0 : p);
          } else {
            progress.set(1);
            stretch.set(-rubberBand(-e.translationY));
          }
        })
        .onEnd((e) => {
          const travel = cardHeight.get() + bottomGap;
          stretch.set(withSpring(0, MOTION_SPRING.tray));
          if (
            e.translationY > travel * DISMISS_FRACTION ||
            e.velocityY > DISMISS_VELOCITY
          ) {
            progress.set(
              withTiming(
                0,
                { ...SHEET_CLOSE_TIMING, duration: 220 },
                (finished) => {
                  if (finished) runOnJS(callOnClose)();
                }
              )
            );
          } else {
            progress.set(
              withSpring(1, {
                ...MOTION_SPRING.tray,
                velocity: -e.velocityY / travel,
              })
            );
          }
        }),
    [bottomGap, callOnClose, cardHeight, progress, stretch, dismissible]
  );

  // Keyboard: 0 → -keyboardHeight, frame-synced on the UI thread. The card
  // rises so it sits EDGE_GAP above the keyboard (the keyboard already covers
  // the safe-area part of the bottom gap).
  const keyboard = useReanimatedKeyboardAnimation();
  const cardStyle = useAnimatedStyle(() => {
    const p = progress.get();
    const kb = -keyboard.height.get();
    const lift = kb > 0 ? Math.max(0, kb - (bottomGap - EDGE_GAP)) : 0;
    if (reducedMotion)
      return { opacity: p, transform: [{ translateY: -lift }] };
    const travel = cardHeight.get() + bottomGap + 24;
    return {
      opacity: 1,
      transform: [{ translateY: (1 - p) * travel + stretch.get() - lift }],
    };
  });
  const scrimStyle = useAnimatedStyle(() => ({ opacity: progress.get() }));
  const contentBoxStyle = useAnimatedStyle(() => ({
    height: contentHeight.get(),
  }));

  const onCardLayout = useCallback(
    (e: LayoutChangeEvent) => cardHeight.set(e.nativeEvent.layout.height),
    [cardHeight]
  );

  const settle = useCallback(
    (uid: number) => dispatch({ type: "settled", uid }),
    []
  );

  if (!mounted) return null;

  const title = steps[top.id]?.title ?? "";
  const layers: { entry: Entry; role: "in" | "out" }[] = [];
  if (state.leaving) layers.push({ entry: state.leaving, role: "out" });
  layers.push({ entry: top, role: "in" });

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onBack}
    >
      <GestureHandlerRootView style={styles.root}>
        <ContentFrame width={Math.min(trayWidth, window.width - EDGE_GAP * 2)}>
        <View style={styles.overlay}>
          {!hasStage && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.fill,
                { backgroundColor: colors.scrim },
                scrimStyle,
              ]}
            />
          )}
          <Pressable
            style={styles.fill}
            onPress={dismissible ? dismiss : undefined}
            accessibilityLabel="Schließen"
          />

          <View
            style={[styles.cardSlot, { paddingBottom: bottomGap }]}
            pointerEvents="box-none"
          >
            <GestureDetector gesture={pan}>
              <Animated.View
                onLayout={onCardLayout}
                accessibilityViewIsModal
                style={[
                  styles.card,
                  { backgroundColor: colors.sheet, borderColor: colors.border },
                  trayWidth < window.width && { width: trayWidth, alignSelf: 'center' },
                  cardStyle,
                ]}
              >
                {!hideHeader && (
                  <View style={styles.header}>
                    <View style={styles.headerSide}>
                      <AnimatedIconSwap state={depth > 1 ? "back" : "none"}>
                        {depth > 1 ? (
                          <HeaderButton
                            icon="chevron-back"
                            disabled={!dismissible}
                            label="Zurück"
                            onPress={api.pop}
                            color={colors.textPrimary}
                            bg={colors.surface}
                          />
                        ) : (
                          <View style={styles.headerButton} />
                        )}
                      </AnimatedIconSwap>
                    </View>
                    <AnimatedLabel
                      containerStyle={styles.headerTitleBox}
                      style={[
                        styles.headerTitle,
                        { color: colors.textPrimary },
                      ]}
                    >
                      {title}
                    </AnimatedLabel>
                    <View style={[styles.headerSide, styles.headerSideEnd]}>
                      <HeaderButton
                        icon="close"
                        disabled={!dismissible}
                        label="Schließen"
                        onPress={dismiss}
                        color={colors.textPrimary}
                        bg={colors.surface}
                      />
                    </View>
                  </View>
                )}

                <TrayContext.Provider value={api}>
                  <Animated.View style={[styles.contentBox, contentBoxStyle]}>
                    {layers.map(({ entry, role }) => (
                      <StepLayer
                        key={entry.uid}
                        role={role}
                        dir={state.dir}
                        animateIn={role === "in" && state.leaving !== null}
                        reducedMotion={reducedMotion}
                        onHeight={role === "in" ? onStepLayout : undefined}
                        onGone={() => settle(entry.uid)}
                      >
                        {steps[entry.id]?.render(entry.params ?? {}) ?? null}
                      </StepLayer>
                    ))}
                  </Animated.View>
                </TrayContext.Provider>
              </Animated.View>
            </GestureDetector>
          </View>
        </View>
        </ContentFrame>
      </GestureHandlerRootView>
    </Modal>
  );
}

function HeaderButton({
  icon,
  label,
  onPress,
  color,
  bg,
  disabled = false,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  disabled?: boolean;
  onPress: () => void;
  color: string;
  bg: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      accessibilityState={{ disabled }}
      style={[
        styles.headerButton,
        { backgroundColor: bg, opacity: disabled ? 0.4 : 1 },
      ]}
    >
      <Ionicons name={icon} size={18} color={color} />
    </Pressable>
  );
}

/**
 * One step's content. The same instance moves from role "in" to "out" when
 * the stack changes (it keeps its key), so nothing remounts mid-transition.
 */
function StepLayer({
  role,
  dir,
  animateIn,
  reducedMotion,
  onHeight,
  onGone,
  children,
}: {
  role: "in" | "out";
  dir: 1 | -1;
  animateIn: boolean;
  reducedMotion: boolean;
  onHeight?: (h: number) => void;
  onGone: () => void;
  children: React.ReactNode;
}) {
  const p = useSharedValue(animateIn ? 0 : 1);
  // Direction is frozen per layer so a quick push → pop reads naturally.
  const enterDir = useSharedValue<number>(dir);

  useEffect(() => {
    if (role === "in") {
      enterDir.set(dir);
      if (p.get() < 1) {
        p.set(
          reducedMotion
            ? withTiming(1, {
                ...MOTION_TIMING.reduced,
                reduceMotion: ReduceMotion.Never,
              })
            : withTiming(1, MOTION_TIMING.tray)
        );
      }
      return undefined;
    }
    enterDir.set(dir);
    p.set(
      withTiming(
        0,
        reducedMotion
          ? { ...MOTION_TIMING.reduced, reduceMotion: ReduceMotion.Never }
          : MOTION_TIMING.exit
      )
    );
    const t = setTimeout(onGone, MOTION_DURATION.exit + 60);
    return () => clearTimeout(t);
    // onGone is stable per entry for the layer's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  const style = useAnimatedStyle(() => {
    const v = p.get();
    if (reducedMotion) return { opacity: v, transform: [] };
    const d = enterDir.get();
    if (role === "out") {
      return {
        opacity: v,
        transform: [
          { translateX: -d * 8 * (1 - v) },
          { scale: 0.98 + 0.02 * v },
        ],
      };
    }
    return {
      // The new step appears once the old one has mostly left.
      opacity: v < 0.25 ? 0 : (v - 0.25) / 0.75,
      transform: [{ translateX: d * 16 * (1 - v) }],
    };
  });

  return (
    <Animated.View
      pointerEvents={role === "in" ? "auto" : "none"}
      importantForAccessibility={role === "in" ? "auto" : "no-hide-descendants"}
      accessibilityElementsHidden={role === "out"}
      onLayout={
        onHeight ? (e) => onHeight(e.nativeEvent.layout.height) : undefined
      }
      style={[styles.layer, style]}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  overlay: { flex: 1, justifyContent: "flex-end" },
  cardSlot: { paddingHorizontal: EDGE_GAP },
  fill: { ...StyleSheet.absoluteFill },
  card: {
    borderRadius: TRAY_RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  header: {
    height: HEADER_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: TRAY_PADDING - 4,
    marginTop: 4,
  },
  headerSide: { width: 44, alignItems: "flex-start" },
  headerSideEnd: { alignItems: "flex-end" },
  headerTitleBox: { flex: 1 },
  headerTitle: { fontFamily: fontFamily.heading, fontSize: 17 },
  headerButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  contentBox: { overflow: "hidden" },
  layer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: TRAY_PADDING,
    paddingBottom: TRAY_PADDING,
  },
});

export default DynamicTray;
