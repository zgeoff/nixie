import { toErrorFields } from '@heynixie/logger';
import type { HTTPTransportOptions } from '../types.ts';

interface EndWait {
  readonly sessionID: string;

  // With ended, a lock closes nothing.
  readonly until: 'ended' | 'locked';

  // Hears why whatever the session has open must close, and nothing once the signal aborts, because
  // then nothing is open.
  readonly onEnd: (end: 'signed-out' | 'locked') => void;
}

// Waits until whatever a session has open must close. A wait that fails can miss a lock, so it counts
// as one, and signs nobody out.
export async function waitForEnd(
  ports: Pick<HTTPTransportOptions, 'log' | 'signedIn'>,
  wait: EndWait,
  signal: AbortSignal,
): Promise<void> {
  try {
    await ports.signedIn.waitForClose({
      sessionID: wait.sessionID,
      until: wait.until,
      signal,
      onClose: (close) => {
        const end = close === 'ended' ? 'signed-out' : 'locked';

        wait.onEnd(end);
      },
    });
  } catch (error) {
    if (signal.aborted) {
      return;
    }

    ports.log('web.session_wait_failed', { ...toErrorFields(error) }, 'warn');
    wait.onEnd('locked');
  }
}
