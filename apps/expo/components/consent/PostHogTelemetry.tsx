/**
 * PostHog telemetry — screen tracking + user identify.
 *
 * Mounts inside <ThemedLayout /> (descendant of both ConditionalPostHogProvider
 * and UserProvider). The outer wrapper checks consent first; the inner only
 * runs when analytics consent is granted, which is the same condition under
 * which ConditionalPostHogProvider mounts the real <PostHogProvider>. That
 * means usePostHog() is always called inside an actual provider — no
 * "called without a PostHog client" warning.
 */

import React, { useEffect, useRef, useState } from 'react';
import { usePathname, useSegments } from 'expo-router';
import { usePostHog } from 'posthog-react-native';
import { useConsent } from '@/context/ConsentContext';
import { useUser } from '@/context/UserContext';
import { getScreenName } from '@/hooks/useAnalytics';
import { POSTHOG_SUPPORTED, setAnalyticsClient } from '@/lib/analytics';
import { analyticsIdFor, analyticsPath, needsResetBefore } from '@/lib/analytics-id';

export function PostHogTelemetry() {
  const { ready, preferences } = useConsent();
  // Mirrors ConditionalPostHogProvider exactly, including the iOS gate, so the
  // inner hook never runs outside a real provider.
  if (!ready || !preferences.analytics || !POSTHOG_SUPPORTED) return null;
  return <PostHogTelemetryInner />;
}

function PostHogTelemetryInner() {
  const posthog = usePostHog();
  const { user } = useUser();
  const pathname = usePathname();
  const segments = useSegments();
  const identifiedFor = useRef<string | null>(null);
  const lastUserRef = useRef<string | null>(null);
  // False until a wallet address stored as the id by an older version is gone,
  // so that no event is sent under it any more.
  const [clean, setClean] = useState(false);

  useEffect(() => {
    if (!posthog) return;
    let cancelled = false;
    void posthog
      .ready()
      .then(() => {
        if (cancelled) return;
        // `[]` = keep nothing. A plain reset() keeps the device id, which would
        // still tie the new id to the old one.
        if (needsResetBefore(posthog.getDistinctId(), null)) posthog.reset([]);
        setClean(true);
      })
      .catch(() => {
        // Storage unavailable: stay silent rather than risk the old id.
      });
    return () => {
      cancelled = true;
    };
  }, [posthog]);

  // Publish the live client to the module-level analytics façade so that
  // `track()` call-sites can fire custom events without needing the provider.
  useEffect(() => {
    if (!clean) return;
    setAnalyticsClient(posthog ?? null);
    return () => setAnalyticsClient(null);
  }, [posthog, clean]);

  // Screen tracking
  useEffect(() => {
    if (!posthog || !clean || !pathname) return;
    // Invite tokens and wallet addresses never go to analytics. The screen name
    // can be built from the path, so it gets the cleaned one too.
    const path = analyticsPath(pathname);
    posthog.screen(getScreenName(path, segments), { path });
  }, [posthog, clean, pathname, segments]);

  // Identify on user change; reset on logout
  useEffect(() => {
    if (!posthog || !clean) return;
    let cancelled = false;
    if (user?.wallet_address) {
      const wallet = user.wallet_address;
      const props = {
        tier: user.tier,
        onboarding_completed: !!user.onboarding_completed_at,
        is_verified_citizen: !!user.is_verified_citizen,
      };
      if (identifiedFor.current !== wallet) {
        void analyticsIdFor(wallet).then((id) => {
          if (cancelled || !id) return;
          if (needsResetBefore(posthog.getDistinctId(), id)) posthog.reset([]);
          posthog.identify(id, props);
          identifiedFor.current = wallet;
        });
      } else {
        posthog.capture('$set', { $set: props });
      }
      lastUserRef.current = wallet;
    } else if (lastUserRef.current) {
      posthog.reset();
      identifiedFor.current = null;
      lastUserRef.current = null;
    }
    return () => {
      cancelled = true;
    };
  }, [
    posthog,
    clean,
    user?.wallet_address,
    user?.tier,
    user?.onboarding_completed_at,
    user?.is_verified_citizen,
  ]);

  return null;
}
