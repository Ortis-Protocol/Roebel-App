/**
 * Runs `task` once the JS thread is idle, at the latest after `timeoutMs`.
 *
 * Replacement for `InteractionManager.runAfterInteractions`, which React Native 0.87 removed
 * (SDK 58+): reading it now yields undefined and calling it crashed the root layout at launch.
 * Browsers without requestIdleCallback (Safari) fall back to a short timer.
 */
export function runWhenIdle(task: () => void, timeoutMs = 2000): { cancel: () => void } {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(() => task(), { timeout: timeoutMs });
    return { cancel: () => cancelIdleCallback(id) };
  }
  const id = setTimeout(task, Math.min(timeoutMs, 50));
  return { cancel: () => clearTimeout(id) };
}
