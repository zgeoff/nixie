import { ignoreRejection } from '@zgeoff/std';
import { useEffect } from 'react';

// Keeps the screen awake while a page of the screen is on show. The browser drops a wake lock when the
// page hides, so a page that shows again asks for it again.
export function useWakeLock(isActive: boolean): void {
  useEffect(() => {
    if (!isActive || globalThis.navigator.wakeLock === undefined) {
      return () => {};
    }

    const held: { lock: WakeLockSentinel | null; isStopped: boolean } = {
      lock: null,
      isStopped: false,
    };

    const acquire = async (): Promise<void> => {
      try {
        const lock = await globalThis.navigator.wakeLock.request('screen');

        if (held.isStopped) {
          await lock.release();
        } else {
          held.lock = lock;
        }
      } catch {
        // a refused request leaves the screen to the display's own sleep setting
      }
    };

    const handleVisibility = (): void => {
      if (globalThis.document.visibilityState === 'visible' && held.lock?.released !== false) {
        ignoreRejection(
          acquire(),
          "a refused request leaves the screen to the display's own sleep setting",
        );
      }
    };

    ignoreRejection(
      acquire(),
      "a refused request leaves the screen to the display's own sleep setting",
    );

    globalThis.document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      held.isStopped = true;

      globalThis.document.removeEventListener('visibilitychange', handleVisibility);

      ignoreRejection(held.lock?.release(), 'a lock that is released already needs no release');
    };
  }, [isActive]);
}
