import type { Clock } from '@heynixie/clock';
import { abortWaitMs } from './constants';
import type { LoopGuest } from './types';

export interface BoundedGuestOptions {
  readonly clock: Pick<Clock, 'sleep'>;
  readonly log: (event: string, fields: Readonly<Record<string, string | number>>) => void;

  // runs once when the wait gives up on the guest's stop, and returns at once
  readonly onAbandoned: () => void;
}

// The guest with a stop that calls the guest's own stop once and waits for it at most abortWaitMs,
// however many callers wait. A guest that never stops holds no session guard and no forget: the
// abandon hook marks what holds it as never used again and removes it with no wait.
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
    options.onAbandoned();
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
