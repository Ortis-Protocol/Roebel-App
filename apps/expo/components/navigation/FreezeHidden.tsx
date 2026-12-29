/**
 * Stops React from re-rendering a main section while another section is on screen.
 *
 * The tab navigator's own `freezeOnBlur` does nothing since expo-router 59 (it passes a fixed
 * `false` to react-native-screens), so every section opened once was rendered again on each tab
 * switch and each context change. Same technique as react-freeze: a suspended Suspense boundary
 * keeps state, views and running effects, but holds updates back until the section is shown.
 *
 * Only the TAB decides, never a detail page on top: a section under a detail page stays live, or
 * going back would reveal an empty screen.
 */
import React, { Suspense, use, useEffect, useState } from 'react';
import { useNavigationState } from 'expo-router/react-navigation';

/** Let the leaving section finish its blur work (and quick there-and-back taps cost nothing). */
const FREEZE_DELAY_MS = 400;

const never = new Promise<never>(() => {});

function Hold({ frozen, children }: { frozen: boolean; children: React.ReactNode }) {
  if (frozen) use(never);
  return <>{children}</>;
}

export default function FreezeHidden({ routeKey, children }: { routeKey: string; children: React.ReactNode }) {
  const shown = useNavigationState((state) => state.routes[state.index]?.key === routeKey);
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (shown) return undefined;
    const timer = setTimeout(() => setSettled(true), FREEZE_DELAY_MS);
    return () => {
      clearTimeout(timer);
      setSettled(false);
    };
  }, [shown]);

  return (
    <Suspense fallback={null}>
      <Hold frozen={!shown && settled}>{children}</Hold>
    </Suspense>
  );
}
