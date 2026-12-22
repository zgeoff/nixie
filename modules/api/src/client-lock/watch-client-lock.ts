import { ignoreRejection } from '@zgeoff/std';
import type { APIContext } from '../types';
import { readClientLock } from '../utils/read-client-lock';

export async function watchClientLock(context: APIContext, identityID: string, onLock: () => void) {
  const listeners =
    context.clients.locks.get(identityID) ?? new Set<(deadlineMs: number | null) => void>();

  context.clients.locks.set(identityID, listeners);

  let timer = new AbortController();

  let changed = false;

  const update = (deadlineMs: number | null) => {
    changed = true;

    timer.abort();

    timer = new AbortController();

    if (deadlineMs === null) {
      return;
    }

    const remainingMs = deadlineMs - context.clock.now();

    if (remainingMs <= 0) {
      onLock();

      return;
    }

    const signal = timer.signal;

    const wait = async () => {
      try {
        await context.clock.sleep(remainingMs, signal);

        if (!signal.aborted) {
          context.logger?.('client.idle_locked', { identityID, deadlineMs });
          context.clients.updateLock(identityID, deadlineMs);
        }
      } catch {
        if (!signal.aborted) {
          onLock();
        }
      }
    };

    ignoreRejection(wait(), 'a failed wait locks the client');
  };

  listeners.add(update);

  const stop = () => {
    timer.abort();
    listeners.delete(update);

    if (listeners.size === 0 && context.clients.locks.get(identityID) === listeners) {
      context.clients.locks.delete(identityID);
    }
  };

  try {
    const state = await readClientLock(context.log.writer.db, identityID, context.clock);

    if (!changed) {
      const deadlineMs = state.locked ? state.serverNowMs : state.idleUntilMs;

      update(deadlineMs);
    }

    return stop;
  } catch (error) {
    stop();
    throw error;
  }
}
