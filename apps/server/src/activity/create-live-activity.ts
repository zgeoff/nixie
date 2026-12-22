import type { APIContext } from '@heynixie/api';
import type { Clock } from '@heynixie/clock';
import { ignoreRejection } from '@zgeoff/std';
import type { ActivityTurn } from './read-activity-turn';

interface ActivityOptions {
  readonly clock: Clock;
  readonly subscribe: (wake: () => void) => () => void;
  readonly readTurn: (thread: string) => Promise<ActivityTurn | null>;
  readonly generate: (
    thread: string,
    turn: ActivityTurn,
    signal: AbortSignal,
  ) => Promise<string | null>;
}

interface Watch {
  readonly viewers: Set<() => void>;
  readonly stop: () => void;
  readonly read: () => string | null | undefined;
}

interface Attempt {
  readonly latest: number;
  readonly at: number;
}

export function createLiveActivity(options: ActivityOptions): NonNullable<APIContext['activity']> {
  const watches = new Map<string, Watch>();

  // Keep just the throttle across a tab hiding and reopening. Never cache text without a viewer.
  const attempts = new Map<string, Attempt>();

  return {
    read: (thread) => watches.get(thread)?.read(),
    subscribe: (thread, onChange) => {
      const watch = watches.get(thread) ?? startWatch(options, thread, attempts);

      watches.set(thread, watch);
      watch.viewers.add(onChange);

      return () => {
        if (watch.viewers.delete(onChange) && watch.viewers.size === 0) {
          watches.delete(thread);
          watch.stop();
        }
      };
    },
  };
}

function startWatch(
  options: ActivityOptions,
  thread: string,
  attempts: Map<string, Attempt>,
): Watch {
  const viewers = new Set<() => void>();

  let text: string | null = null;
  let start: number | undefined;
  let request: AbortController | undefined;
  let timer: AbortController | undefined;
  let last: Attempt | undefined;
  let reading = false;
  let dirty = false;
  let pending: string | null | undefined;
  let waiting = false;

  const wake = (): void => {
    dirty = true;

    if (!reading) {
      ignoreRejection(refresh(), 'a failed read shows no activity until the next change');
    }
  };

  const wait = async (delayMs: number, signal: AbortSignal): Promise<void> => {
    try {
      await options.clock.sleep(delayMs, signal);

      if (!signal.aborted) {
        wake();
      }
    } catch {
      // A commit or the last viewer leaving cancels the wait.
    }
  };

  const refresh = async (): Promise<void> => {
    const previousText = text;

    reading = true;

    while (dirty) {
      dirty = false;

      const turn = await options.readTurn(thread).catch(() => null);

      if (dirty || viewers.size === 0) {
        continue;
      }

      timer?.abort();

      if (turn?.start !== start) {
        start = turn?.start;
        request?.abort();
        request = undefined;
        text = null;
      } else if (pending !== undefined) {
        text = pending;
      }

      pending = undefined;

      if (turn === null || request !== undefined) {
        continue;
      }

      const previous = last ?? attempts.get(thread);

      if (previous?.latest === turn.latest) {
        continue;
      }

      const now = options.clock.now();
      const earliest = previous === undefined ? 0 : previous.at + 15_000;
      const due = Math.max(turn.startedAt + 6000, earliest);

      if (due > now) {
        timer = new AbortController();

        ignoreRejection(
          wait(due - now, timer.signal),
          'a cancelled wait leaves the text to the next change',
        );

        continue;
      }

      attempts.delete(thread);

      const oldest = attempts.keys().next().value;

      if (attempts.size >= 256 && oldest !== undefined) {
        attempts.delete(oldest);
      }

      last = { latest: turn.latest, at: now };

      attempts.set(thread, last);

      request = new AbortController();

      ignoreRejection(generate(turn, request), 'a turn whose text failed shows none');
    }

    reading = false;

    if (waiting || text !== previousText) {
      waiting = false;

      for (const notify of viewers) {
        notify();
      }
    }
  };

  const generate = async (turn: ActivityTurn, controller: AbortController): Promise<void> => {
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]);

    const line = await options.generate(thread, turn, signal).catch(() => null);

    if (!controller.signal.aborted) {
      request = undefined;
      pending = signal.aborted ? null : line;

      wake();
    }
  };

  const unsubscribe = options.subscribe(wake);

  wake();

  return {
    viewers,
    read: () => {
      waiting ||= reading && text !== null;

      return waiting ? undefined : text;
    },
    stop: () => {
      unsubscribe();
      request?.abort();
      timer?.abort();
    },
  };
}
