import { useEffect, useState } from 'react';
import { runWhenIdle } from '@/lib/run-when-idle';

/**
 * False on the first render, true once the initial interactions/animations
 * have settled (with a short safety timeout in case the thread never
 * goes idle). Used to keep below-the-fold sections off
 * the first frame so the visible top of a screen paints first.
 */
export function useAfterInteractions(maxWaitMs = 400): boolean {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      setReady(true);
    };
    const handle = runWhenIdle(finish, maxWaitMs);
    // Safety net: idle callbacks can starve under a long-running animation.
    const timeout = setTimeout(finish, maxWaitMs);
    return () => {
      done = true;
      handle.cancel();
      clearTimeout(timeout);
    };
  }, [maxWaitMs]);

  return ready;
}
