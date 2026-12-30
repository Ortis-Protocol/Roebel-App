/**
 * Startup configuration of EAS Observe. Must be loaded with a bare
 * `import '@/lib/observe-config'` before the root layout renders.
 *
 * The expo-router integration (per-route cold_ttr/warm_ttr/tti) must be enabled
 * ONCE, before any screen mounts: useObserve() in the root layout throws a fatal
 * when it changes between two renders.
 *
 * Why a file of its own: with EXPO_INLINE_REQUIRES=1 Metro evaluates a module
 * when one of its imports is first USED. ObserveConsentGate is first used in the
 * layout's JSX, after useObserve() has run, so configuring there crashed every
 * start (update b383bc4a, 2026-12-30). A bare import has no binding to defer, so
 * Metro always evaluates it in place.
 */

import { Observe } from 'expo-observe';

type ObserveConfig = Parameters<typeof Observe.configure>[0];

/**
 * configure() is a FULL REPLACEMENT: fields absent from the call reset to their
 * defaults. Every call goes through here so the router integration never changes.
 */
export function configureObserve(dispatchingEnabled: boolean): void {
  try {
    Observe.configure({
      dispatchingEnabled,
      dispatchInDebug: false,
      integrations: { 'expo-router': true },
      // Errors stay OUT of Observe: SDK 59 records unhandled JS errors by default, but the
      // consent gate only covers `analytics`. Crash data belongs to the `crash` consent (Sentry).
      errorHandlingEnabled: false,
      ignoredEvents: ['exception'],
      // JS-thread freezes over half a second are reported, to find the screens that feel stuck.
      longTaskThreshold: 500,
    } satisfies ObserveConfig);
  } catch {
    // Native module absent (Expo Go, or a runtime built before expo-observe).
    // Nothing is being collected, so there is nothing to configure.
  }
}

// Dispatch starts OFF: consent is unknown until ObserveConsentGate has read it.
configureObserve(false);
