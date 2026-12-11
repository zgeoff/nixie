import type { Clock } from '@heynixie/clock';
import { abortWaitMs } from './constants';
import type { LoopGuest } from './types';

export interface BoundedGuestOptions {
  readonly clock: Pick<Clock, 'sleep'>;
  readonly log: (event: string, fields: Readonly<Record<string, string | number>>) => void;

  // runs once when the guest's stop ends with no confirmed exit, and returns at once
  readonly onAbandoned: () => void;
}

// The guest with a stop that calls the guest's own stop once and waits at most abortWaitMs, however
// many callers wait. A stop that fails or never ends holds no guard or forget: the abandon hook
// marks what holds the guest, which may still run, as never used again, and removes it unawaited.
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
  }

  if (stopped !== 'done') {
    options.onAbandoned();
  }
}

async function waitAtMostLimit(
  work: Promise<'done' | 'failed'>,
  clock: Pick<Clock, 'sleep'>,
): Promise<'done' | 'failed' | 'waited'> {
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

async function runGuestStop(
  guest: LoopGuest,
  options: BoundedGuestOptions,
): Promise<'done' | 'failed'> {
  try {
    await guest.stop();

    return 'done';
  } catch (error) {
    options.log('loop_guest.stop_failed', {
      error: error instanceof Error ? error.message : String(error),
    });

    return 'failed';
  }
}
