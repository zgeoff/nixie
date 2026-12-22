import type { StoppedProjection } from '../core-tier/types.ts';
import type { KernelContext } from '../kernel-parts.ts';
import type { ActionID, Clock, FailingWorker } from '../types.ts';
import { createWaker } from '../wake/create-waker.ts';
import { buildFailureEvent } from './build-failure-event.ts';
import type { FailureChange } from './build-failure-event.ts';
import { buildNextFailure } from './build-next-failure.ts';
import { isFailureShown } from './is-failure-shown.ts';
import type { WorkFailure } from './types.ts';

export interface FailureRecorder {
  // Resolves once the log holds the failure, when it is the worker's first in this run.
  readonly recordFailure: (failure: WorkFailure) => Promise<void>;

  // Only changes memory, so a commit hook may call it. The index stays listed until a restart.
  readonly recordStopped: (stopped: StoppedProjection) => void;

  // The worker's work succeeded, or the send no longer waits. Each only changes memory too.
  readonly clearWorker: (worker: string) => void;
  readonly clearSend: (actionID: ActionID) => void;

  // The failures that show, oldest first, with every known secret cut from the reasons.
  readonly list: () => readonly FailingWorker[];

  // Starts to log, and writes what started to show before it. Nothing is logged until then.
  readonly start: (write: KernelContext['write']) => void;

  // Resolves once no write of its own is under way. A change still unwritten is dropped.
  readonly stop: () => Promise<void>;
}

export interface FailureRecorderOptions {
  readonly clock: Clock;
  readonly scrubText: (text: string) => string;
  readonly onFailure: (failure: WorkFailure) => void;
}

interface UnwrittenChange {
  readonly change: FailureChange;
  readonly failure: FailingWorker;
}

const RETRY_WRITE_MS = 30_000;

// Each change wakes the writes, so this only bounds a lost wake.
const IDLE_MS = 60_000;

// Holds what keeps failing in the background: the workers' rounds, the sends the rules can't be
// checked for, and the indexes in memory that stopped. Only this process runs them, so memory is
// enough, and a restart forgets it.
export function createFailureRecorder(options: FailureRecorderOptions): FailureRecorder {
  const failures = new Map<string, FailingWorker>();

  // The latest unwritten change of each failure. Whoever reads the event reads the whole list again,
  // so a change that never got written needs no event once a later one replaced it.
  const unwritten = new Map<string, UnwrittenChange>();
  const logged = new Set<string>();

  const waker = createWaker();

  const stopping = new AbortController();

  const state: { write: KernelContext['write'] | null; writes: Promise<void> | null } = {
    write: null,
    writes: null,
  };

  // Cut on the way out as well, because an index can stop at start, before nixie has loaded the
  // secrets to cut.
  const toShown = (failure: FailingWorker): FailingWorker => ({
    ...failure,
    reason: options.scrubText(failure.reason),
  });

  const queueChange = (key: string, change: FailureChange, failure: FailingWorker): void => {
    unwritten.set(key, { change, failure });
    waker.wake();
  };

  const update = (key: string, failure: FailingWorker): void => {
    const earlier = failures.get(key);

    failures.set(key, toShown(failure));

    if (isFailureShown(failure) && (earlier === undefined || !isFailureShown(earlier))) {
      queueChange(key, 'failing', failure);
    }
  };

  const clear = (key: string): void => {
    const failure = failures.get(key);

    if (failure === undefined) {
      return;
    }

    failures.delete(key);

    if (isFailureShown(failure)) {
      queueChange(key, 'recovered', failure);
    }
  };

  // Reads the change inside the write, so one that a commit just before it replaced is never logged,
  // such as the reason of a send whose action was forgotten.
  const writeChange = async (write: KernelContext['write'], key: string): Promise<void> => {
    const written = await write(async (ktx) => {
      const next = unwritten.get(key);

      if (next !== undefined) {
        await ktx.append({
          ...buildFailureEvent(next.change, toShown(next.failure)),
          subject: { type: 'kernel.worker', id: ktx.newID() },
        });
      }

      return next;
    });

    if (unwritten.get(key) === written) {
      unwritten.delete(key);
    }
  };

  // Returns whether every change is written.
  const writeChanges = async (write: KernelContext['write']): Promise<boolean> => {
    try {
      while (unwritten.size > 0 && !stopping.signal.aborted) {
        for (const key of unwritten.keys()) {
          await writeChange(write, key);
        }
      }

      return true;
    } catch {
      return false;
    }
  };

  const runWrites = async (write: KernelContext['write']): Promise<void> => {
    while (!stopping.signal.aborted) {
      const woken = waker.arm();

      const isWritten = await writeChanges(write);

      const sleepMs = isWritten ? IDLE_MS : RETRY_WRITE_MS;

      await options.clock.sleep(sleepMs, AbortSignal.any([woken, stopping.signal]));
    }
  };

  // Only the first failure of each worker in this run is logged, so a worker that keeps failing
  // can't grow the log without end.
  const writeFirstFailure = async (failure: WorkFailure): Promise<void> => {
    if (state.write === null || failure.send !== undefined || logged.has(failure.worker)) {
      return;
    }

    logged.add(failure.worker);

    try {
      await state.write((ktx) =>
        ktx.append({
          kind: 'kernel.worker-failed',
          subject: { type: 'kernel.worker', id: ktx.newID() },
          clear: { worker: failure.worker },
          payload: { reason: options.scrubText(failure.reason) },
        }),
      );
    } catch {
      // The list still shows the failure, and so does the host's own output.
    }
  };

  return {
    recordFailure: async (failure) => {
      const key = buildKey(failure);

      update(key, buildNextFailure(failures.get(key), failure, options.clock.now()));

      await writeFirstFailure(failure);

      options.onFailure({ worker: failure.worker, reason: failure.reason });
    },
    recordStopped: (stopped) => {
      update(`index ${stopped.name}`, {
        worker: stopped.name,
        times: 1,
        sinceMs: options.clock.now(),
        reason: stopped.reason,
        untilRestart: true,
      });
    },
    clearWorker: (worker) => {
      clear(buildWorkerKey(worker));
    },
    clearSend: (actionID) => {
      clear(buildSendKey(actionID));
    },
    list: () =>
      [...failures.values()]
        .filter((failure) => isFailureShown(failure))
        .map((failure) => toShown(failure)),
    start: (write) => {
      state.write = write;
      state.writes ??= runWrites(write);
    },
    stop: async () => {
      stopping.abort();

      await state.writes;
    },
  };
}

function buildKey(failure: WorkFailure): string {
  return failure.send === undefined
    ? buildWorkerKey(failure.worker)
    : buildSendKey(failure.send.actionID);
}

function buildWorkerKey(worker: string): string {
  return `worker ${worker}`;
}

function buildSendKey(actionID: ActionID): string {
  return `send ${actionID}`;
}
