import type { Clock } from '@heynixie/kernel';
import type { SessionStanding } from '../state/read-session-standing.ts';
import type { WaitRequest } from '../types.ts';
import type { SessionWait, SessionWaits } from './create-session-waits.ts';

export interface CloseParts {
  readonly waits: SessionWaits;
  readonly clock: Clock;
  readonly readStanding: (sessionID: string) => Promise<SessionStanding>;
}

// Waits for the end of a session, or for its lock too. An idle lock tells nobody that it fell, so the
// wait sleeps until the time that the lock gives, and reads it again.
export async function waitUntilClosed(
  parts: CloseParts,
  request: WaitRequest,
): Promise<'ended' | 'locked'> {
  // The wait begins before the first read, so an end that commits between them is heard.
  const wait = parts.waits.start(request.sessionID, request.until, request.signal);

  try {
    const close = await waitForClose(parts, wait, request);

    // Told while the wait still stands, so nobody finds the session open in between.
    request.onClose?.(close);

    return close;
  } finally {
    wait.leave();
  }
}

async function waitForClose(
  parts: CloseParts,
  wait: SessionWait,
  request: WaitRequest,
): Promise<'ended' | 'locked'> {
  for (;;) {
    const changed = wait.waitForChange();

    const standing = await parts.readStanding(request.sessionID);

    if (standing.kind === 'ended') {
      return 'ended';
    }

    if (standing.kind === 'locked' && request.until === 'locked') {
      return 'locked';
    }

    if (standing.kind === 'open') {
      wait.keep(standing.session);
    }

    if (wait.readClose() === null) {
      const locksAtMs =
        request.until === 'locked' && standing.kind === 'open' ? standing.locksAtMs : null;

      await waitForWake(parts.clock, changed, locksAtMs);
    }

    request.signal.throwIfAborted();

    const close = wait.readClose();

    if (close === 'stopped') {
      throw new Error('nixie stopped while a session was open');
    }

    if (close === 'ended' || close === 'locked') {
      return close;
    }
  }
}

// Returns at the change, or once the time comes.
async function waitForWake(
  clock: Clock,
  changed: Promise<undefined>,
  untilMs: number | null,
): Promise<void> {
  if (untilMs === null) {
    await changed;

    return;
  }

  const done = new AbortController();

  try {
    await Promise.race([changed, clock.sleep(untilMs - clock.now(), done.signal)]);
  } finally {
    done.abort();
  }
}
