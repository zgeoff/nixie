import type { Clock } from '@heynixie/clock';
import { abortWaitMs } from './constants';
import type { LoopGuest } from './types';

export interface BoundedGuestOptions {
  readonly clock: Pick<Clock, 'sleep'>;
  readonly log: (event: string, fields: Readonly<Record<string, string | number>>) => void;

  // runs once when the wait gives up on the guest's stop
  readonly onAbandoned: () => Promise<unknown>;
}

// The guest with a stop that calls the guest's own stop once and waits for it at most abortWaitMs,
// however many callers wait. A guest that never stops holds no session guard and no forget: the
// abandon hook removes what holds it, and the stop waits for that removal at most abortWaitMs too.
export function buildBoundedGuest(guest: LoopGuest, options: BoundedGuestOptions): LoopGuest {
  const state: { stopped: Promise<void> | null } = { stopped: null };

  return {
    send: guest.send,
    frames: guest.frames,
    stop: () => {
      state.stopped ??= waitForStop(guest, options);

      return state.stopped;
    },
  };
}

async function waitForStop(guest: LoopGuest, options: BoundedGuestOptions): Promise<void> {
  const stopped = await waitAtMostLimit(runGuestStop(guest, options), options.clock);

  if (stopped === 'waited') {
    options.log('loop_guest.stop_abandoned', { waitedMs: abortWaitMs });

    const removed = await waitAtMostLimit(runAbandonHook(options), options.clock);

    if (removed === 'waited') {
      options.log('loop_guest.removal_abandoned', { waitedMs: abortWaitMs });
    }
  }
}

async function waitAtMostLimit(
  work: Promise<'done'>,
  clock: Pick<Clock, 'sleep'>,
): Promise<'done' | 'waited'> {
  const limit = new AbortController();

  const first = await Promise.race([work, waitForLimit(clock, limit.signal)]);

  limit.abort();

  return first;
}

async function waitForLimit(clock: Pick<Clock, 'sleep'>, signal: AbortSignal): Promise<'waited'> {
  try {
    await clock.sleep(abortWaitMs, signal);
  } catch {
    // the work ended first and aborted the wait
  }

  return 'waited';
}

async function runGuestStop(guest: LoopGuest, options: BoundedGuestOptions): Promise<'done'> {
  try {
    await guest.stop();
  } catch (error) {
    options.log('loop_guest.stop_failed', {
      error: error instanceof Error ? error.message : String(error),
    });
  }

  return 'done';
}

async function runAbandonHook(options: BoundedGuestOptions): Promise<'done'> {
  try {
    await options.onAbandoned();
  } catch (error) {
    options.log('loop_guest.removal_failed', {
      error: error instanceof Error ? error.message : String(error),
    });
  }

  return 'done';
}
