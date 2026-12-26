import type { MarkedProjection, StoppedProjection } from '../core-tier/types.ts';
import type { KernelContext } from '../kernel-parts.ts';
import type { ActionID, Clock, FailingWorker, Log, LogFields } from '../types.ts';
import { createWaker } from '../wake/create-waker.ts';
import { buildFailureEvent } from './build-failure-event.ts';
import type { FailureChange } from './build-failure-event.ts';
import { buildNextFailure } from './build-next-failure.ts';
import { WORKER_FAILED } from './constants.ts';
import { isFailureShown } from './is-failure-shown.ts';
import type { WorkFailure } from './types.ts';

export interface FailureRecorder {
  // Resolves once the log holds the failure, when it is the worker's first in this run.
  readonly recordFailure: (failure: WorkFailure) => Promise<void>;

  // Only changes memory, so a commit hook may call it. The index stays listed until a restart.
  readonly recordStopped: (stopped: StoppedProjection) => void;

  // Only changes memory too. A start that rebuilds the projection whole lists it no more.
  readonly recordMarked: (marked: MarkedProjection) => void;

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
  readonly log: Log;
}

interface UnwrittenChange {
  readonly key: string;
  readonly change: FailureChange;
  readonly failure: FailingWorker;
}

const RETRY_WRITE_MS = 30_000;

// Each change wakes the writes, so this only bounds a lost wake.
const IDLE_MS = 60_000;

// Holds what keeps failing in the background: the workers' rounds, the sends the rules can't be
// checked for, and the projections that stopped or need a rebuild. Only this process runs them, so
// memory is enough, and a restart forgets it.
export function createFailureRecorder(options: FailureRecorderOptions): FailureRecorder {
  const failures = new Map<string, FailingWorker>();

  // The changes the log doesn't hold yet, oldest first.
  const unwritten: UnwrittenChange[] = [];

  const logged = new Set<string>();

  // Each failing work that has a line, with the class of the last error it names.
  const lines = new Map<string, { readonly errorClass: string; readonly work: LogFields }>();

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
    unwritten.push({ key, change, failure });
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

  // The first failure in a row gets a line, and so does each change of its error's class.
  const writeFailureLine = (key: string, failure: WorkFailure): void => {
    const errorClass = [failure.error.error, failure.error.code].join(' ');

    if (lines.get(key)?.errorClass === errorClass) {
      return;
    }

    const work = { worker: failure.worker, ...failure.send };

    lines.set(key, { errorClass, work });
    options.log('kernel.worker_failed', { ...work, ...failure.error }, 'warn');
  };

  const writeEndLine = (key: string, event: string): void => {
    const line = lines.get(key);

    if (line !== undefined) {
      lines.delete(key);
      options.log(event, line.work);
    }
  };

  // Checks inside the write whether a send still waits, because a commit just before it may have
  // forgotten the send's action, and the log must then never get the reason.
  const writeChange = async (
    write: KernelContext['write'],
    next: UnwrittenChange,
  ): Promise<void> => {
    await write(async (ktx) => {
      const keepsReason = next.failure.send === undefined || failures.has(next.key);

      await ktx.append({
        ...buildFailureEvent(next.change, toShown(next.failure), keepsReason),
        subject: { type: 'kernel.worker', id: ktx.newID() },
      });
    });
  };

  // Returns whether every change is written.
  const writeChanges = async (write: KernelContext['write']): Promise<boolean> => {
    try {
      let [next] = unwritten;

      while (next !== undefined && !stopping.signal.aborted) {
        await writeChange(write, next);

        unwritten.shift();

        [next] = unwritten;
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
          kind: WORKER_FAILED,
          subject: { type: 'kernel.worker', id: ktx.newID() },
          clear: { worker: failure.worker },
          payload: { reason: options.scrubText(failure.reason) },
        }),
      );
    } catch {
      // The list still shows the failure, and so does the log line.
    }
  };

  return {
    recordFailure: async (failure) => {
      const key = buildKey(failure);

      update(key, buildNextFailure(failures.get(key), failure, options.clock.now()));
      writeFailureLine(key, failure);

      await writeFirstFailure(failure);
    },
    recordStopped: (stopped) => {
      options.log('kernel.index_stopped', { index: stopped.name }, 'error');

      update(`index ${stopped.name}`, {
        worker: stopped.name,
        times: 1,
        sinceMs: options.clock.now(),
        reason: stopped.reason,
        untilRestart: true,
      });
    },
    recordMarked: (marked) => {
      options.log('kernel.projection_marked', { projection: marked.name }, 'warn');

      update(`projection ${marked.name}`, {
        worker: marked.name,
        times: 1,
        sinceMs: options.clock.now(),
        reason: marked.reason,
        needsRebuild: true,
      });
    },
    clearWorker: (worker) => {
      const key = buildWorkerKey(worker);

      clear(key);
      writeEndLine(key, 'kernel.worker_recovered');
    },
    clearSend: (actionID) => {
      const key = buildSendKey(actionID);

      clear(key);

      // A send stopped or forgotten waits no longer either, and nothing recovered.
      writeEndLine(key, 'kernel.send_wait_ended');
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
