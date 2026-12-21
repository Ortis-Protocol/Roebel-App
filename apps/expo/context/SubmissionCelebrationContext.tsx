/**
 * After something new is submitted (event, listing, service, deal, organisation) the flow
 * navigates to its detail page and calls `celebrateSubmission`. This host then plays a
 * confetti burst over that page and, once it has fallen, opens the "Im Feed teilen" sheet.
 * Mounted once at the root so it survives the navigation away from the form.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import Confetti from '@/components/ui/Confetti';
import ShareToFeedSheet, { type ShareToFeedKind } from '@/components/ShareToFeedSheet';

export type SubmissionCelebration = {
  kind: ShareToFeedKind;
  itemTitle: string;
  imageUrl?: string | null;
  /** Composer route with the item attached; null = confetti only, no share sheet. */
  shareRoute: Href | null;
};

type Phase = 'idle' | 'waiting' | 'confetti' | 'sheet';

/** Lets the detail page mount and settle before the confetti starts. */
const NAVIGATION_SETTLE_MS = 450;

const Ctx = createContext<{ celebrateSubmission: (c: SubmissionCelebration) => void } | null>(null);

export function SubmissionCelebrationProvider({ children }: { children: React.ReactNode }) {
  const reduceMotion = useReducedMotion();
  const [item, setItem] = useState<SubmissionCelebration | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [burstKey, setBurstKey] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const afterConfetti = useCallback(() => {
    setPhase((p) => (p === 'confetti' ? 'sheet' : p));
  }, []);

  const celebrateSubmission = useCallback(
    (c: SubmissionCelebration) => {
      if (timer.current) clearTimeout(timer.current);
      setItem(c);
      setPhase('waiting');
      timer.current = setTimeout(() => {
        if (reduceMotion) {
          setPhase('sheet');
          return;
        }
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        setBurstKey((k) => k + 1);
        setPhase('confetti');
      }, NAVIGATION_SETTLE_MS);
    },
    [reduceMotion],
  );

  const close = useCallback(() => setPhase('idle'), []);

  const share = useCallback(() => {
    const route = item?.shareRoute;
    setPhase('idle');
    if (route) router.push(route);
  }, [item]);

  const value = useMemo(() => ({ celebrateSubmission }), [celebrateSubmission]);

  return (
    <Ctx.Provider value={value}>
      {children}
      {phase === 'confetti' && (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.top]}>
          <Confetti burstKey={burstKey} onDone={afterConfetti} />
        </View>
      )}
      {item?.shareRoute ? (
        <ShareToFeedSheet
          visible={phase === 'sheet'}
          kind={item.kind}
          itemTitle={item.itemTitle}
          imageUrl={item.imageUrl}
          onShare={share}
          onClose={close}
        />
      ) : null}
    </Ctx.Provider>
  );
}

export function useSubmissionCelebration() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useSubmissionCelebration must be used inside SubmissionCelebrationProvider');
  return ctx.celebrateSubmission;
}

const styles = StyleSheet.create({
  top: { zIndex: 1000, elevation: 1000 },
});
