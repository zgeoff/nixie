import { ignoreRejection } from '@zgeoff/std';
import { takeTurn } from './take-turn';
import type { ComputerContext, DesktopState } from './types';

export const defaultIdleMs = 30 * 60 * 1000;

// A hold of null lasts until the function it returns runs.
export function holdAwake(context: ComputerContext, forMs: number | null): () => void {
  const state = context.state;

  const ended = new AbortController();

  state.holds += 1;
  state.idle?.abort();

  const release = (): void => {
    if (ended.signal.aborted) {
      return;
    }

    ended.abort();

    state.holds -= 1;

    scheduleSleep(context);
  };

  if (forMs !== null) {
    ignoreRejection(
      releaseAfter(context.clock.sleep(forMs, ended.signal), release),
      'the timer only sleeps, and an aborted sleep resolves',
    );
  }

  return release;
}

async function releaseAfter(waiting: Promise<unknown>, release: () => void): Promise<void> {
  await waiting;

  release();
}

// Puts the sandbox to sleep once it has idled for its time, unless a call or a hold wants it.
export function scheduleSleep(context: ComputerContext): void {
  const state = context.state;

  if (state.holds > 0 || state.sandbox === null || state.stopped.signal.aborted) {
    return;
  }

  state.idle?.abort();

  const idle = new AbortController();

  state.idle = idle;

  ignoreRejection(
    sleepAfterIdle(context, idle, context.options.idleMs ?? defaultIdleMs),
    'a failed sleep is logged as computer.sleep_failed',
  );
}

async function sleepAfterIdle(
  context: ComputerContext,
  idle: AbortController,
  idleMs: number,
): Promise<void> {
  await context.clock.sleep(idleMs, idle.signal);

  const state = context.state;

  if (idle.signal.aborted || state.sandbox === null || state.holds > 0) {
    return;
  }

  const release = await takeTurn(state, 0, context.clock);

  if (release === null) {
    return;
  }

  try {
    if (idle.signal.aborted || state.sandbox.suspension.kind !== 'memory') {
      return;
    }

    for (const tab of state.tabs.keys()) {
      state.idleClosed.add(tab);
    }

    await stopGuest(state);

    await state.sandbox.suspension.sleep();

    state.isAsleep = true;
  } catch (error) {
    context.options.logger('computer.sleep_failed', { reason: String(error) }, 'warn');
  } finally {
    release();
  }
}

// A guest that stops takes the desktop's windows with it, so a hold on it ends.
export async function stopGuest(state: DesktopState): Promise<void> {
  const guest = state.guest;

  state.guest = null;

  state.tabs.clear();

  ignoreRejection(state.takeover?.end('restart'), 'the take-over logs what fails when it ends');

  if (guest !== null) {
    try {
      await guest.stream.stop();
    } catch {
      // a guest that is already gone has nothing to stop
    }
  }
}
