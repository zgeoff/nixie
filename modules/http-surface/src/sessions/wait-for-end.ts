import { toErrorFields } from '@heynixie/logger';
import type { FeedEnd, HTTPTransportOptions } from '../types.ts';

// Waits until whatever a session has open must close, and says why. It answers null once the signal
// aborts, because then nothing is open. A wait that fails closes it too, and signs nobody out.
export async function waitForEnd(
  ports: Pick<HTTPTransportOptions, 'log' | 'signedIn'>,
  sessionID: string,
  signal: AbortSignal,
): Promise<FeedEnd | null> {
  try {
    await ports.signedIn.waitForClose({ sessionID, until: 'ended', signal });

    return 'signed-out';
  } catch (error) {
    if (signal.aborted) {
      return null;
    }

    ports.log('web.session_wait_failed', { ...toErrorFields(error) }, 'warn');

    return 'stopped';
  }
}
