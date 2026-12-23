import { toErrorFields } from '@heynixie/logger';
import type { ErrorFields } from '@heynixie/logger';
import { describeError } from '../act/describe-error.ts';
import type { AnyScope, Clock, NextWake, Worker } from '../types.ts';
import { createWaker } from '../wake/create-waker.ts';
import type { Commit, CommitWakes } from '../wake/types.ts';
import { pickFailureWaitMs } from './workers/pick-failure-wait-ms.ts';
import { pickSleepMs } from './workers/pick-sleep-ms.ts';
import type { BackOff } from './workers/types.ts';

// isWaiting: a hold on everything kept the work from running, so the next commit may lift it.
interface LoopWake extends NextWake {
  readonly isWaiting?: boolean;
}

interface LoopSignals {
  // Aborts when the host begins to stop. The round goes on, and takes no more work.
  readonly closing: AbortSignal;

  // Aborts once the grace of the stop is over.
  readonly signal: AbortSignal;
}

export interface WorkerLoop {
  readonly name: string;
  readonly everyMs: number;

  // everyMs by default.
  readonly backOffMs?: Worker<AnyScope>['backOffMs'];
  readonly wakesOn?: Worker<AnyScope>['wakesOn'];
  readonly batchesWakes?: boolean;
  readonly work: (atMs: number, signals: LoopSignals) => Promise<LoopWake | void>;
}

export interface WorkerFailure {
  readonly worker: string;
  readonly reason: string;
  readonly error: ErrorFields;
}

interface StoppedLoops {
  readonly abandoned: readonly string[];
  readonly held: boolean;
}

export interface WorkerLoops {
  // Starts no more rounds, and resolves once each round under way has ended.
  readonly close: () => Promise<void>;

  // Stops every loop and waits up to timeoutMs on the clock for the work still running. Then it
  // closes the fence, so no work starts another transaction, and waits up to timeoutMs more for the
  // open transactions. Returns the workers still running, and whether one holds the store.
  readonly stop: (timeoutMs: number) => Promise<StoppedLoops>;
}

// Open until the host's stop gives up on its workers' work; from then a worker's write is refused.
// It counts the transactions workers hold open, so stop knows whether the store is still held.
export interface WorkerFence {
  readonly isClosed: () => boolean;
  readonly close: () => void;
  readonly hold: <T>(work: () => Promise<T>) => Promise<T>;
  readonly isHeld: () => boolean;
  readonly waitUntilFree: () => Promise<void>;
}

export interface WorkerLoopsDeps {
  readonly clock: Clock;
  readonly fence: WorkerFence;
  readonly wakes: CommitWakes;
  readonly onFailure: (failure: WorkerFailure) => Promise<void>;

  // A round that ran and succeeded, so the worker no longer fails.
  readonly onSuccess: (worker: string) => void;
}

// Does each loop's work at once, then again after everyMs, at the due time the work returned or at
// a commit that wakes it, whichever comes first, until stop. Work that fails is reported and the
// loop goes on after its back-off; a report that throws is dropped, so it can't end the loop.
export function startWorkerLoops(loops: readonly WorkerLoop[], deps: WorkerLoopsDeps): WorkerLoops {
  const closing = new AbortController();
  const controller = new AbortController();
  const running = new Set<string>();

  const done = Promise.all(
    loops.map((loop) =>
      runLoop(loop, { ...deps, closing: closing.signal, signal: controller.signal, running }),
    ),
  );

  return {
    close: async () => {
      closing.abort();

      await done;
    },
    stop: async (timeoutMs) => {
      closing.abort();
      controller.abort();

      await waitAtMost(done, timeoutMs, deps.clock);

      deps.fence.close();

      await waitAtMost(deps.fence.waitUntilFree(), timeoutMs, deps.clock);

      // Work that just let go of the store ends a few promise steps later; let them run first.
      await new Promise((resolve) => {
        setImmediate(resolve);
      });

      return { abandoned: [...running], held: deps.fence.isHeld() };
    },
  };
}

interface LoopDeps extends WorkerLoopsDeps, LoopSignals {
  readonly running: Set<string>;
}

async function runLoop(loop: WorkerLoop, deps: LoopDeps): Promise<void> {
  const waker = createWaker();
  const backOff = toBackOff(loop);
  let failures = 0;
  const round = { hasAppended: false, hasSeenCommit: false, isWaiting: false };

  const endListening = deps.wakes.listen((commit) => {
    round.hasSeenCommit = true;

    if (commit.loop === loop.name) {
      round.hasAppended = true;
    } else if (round.isWaiting || isWokenBy(loop, commit)) {
      waker.wake();
    }
  });

  while (!deps.closing.aborted) {
    const atMs = deps.clock.now();

    // Drops the wakes so far: this work reads what those transactions committed.
    waker.arm();

    round.hasAppended = false;
    round.hasSeenCommit = false;

    deps.running.add(loop.name);

    const release = loop.batchesWakes === true ? deps.wakes.hold(loop.name) : null;

    const ended = await runWork(loop, deps, atMs);

    round.isWaiting = ended.kind === 'ended' && ended.wake.isWaiting === true;

    // The hold may have been lifted while this round read it.
    if (round.isWaiting && round.hasSeenCommit) {
      waker.wake();
    }

    release?.();
    deps.running.delete(loop.name);

    if (ended.kind === 'failed') {
      failures += 1;

      await deps.clock.sleep(pickFailureWaitMs(backOff, failures, ended.error), deps.closing);

      continue;
    }

    const wake = ended.wake;

    // A round that a hold kept from running says nothing of the service.
    failures = wake.isWaiting === true ? failures : 0;

    const sleepMs = pickSleepMs({
      everyMs: loop.everyMs,
      backOffMs: backOff.first,
      atMs,
      nowMs: deps.clock.now(),
      nextAtMs: wake.nextAtMs,
      hasAppended: round.hasAppended,
    });

    if (sleepMs > 0) {
      await deps.clock.sleep(sleepMs, AbortSignal.any([deps.closing, waker.arm()]));
    }
  }

  endListening();
}

function toBackOff(loop: WorkerLoop): BackOff {
  const backOffMs = loop.backOffMs ?? loop.everyMs;

  return typeof backOffMs === 'number' ? { first: backOffMs, longest: backOffMs } : backOffMs;
}

function isWokenBy(loop: WorkerLoop, commit: Commit): boolean {
  const kinds = loop.wakesOn?.kinds ?? [];
  const subjectTypes = loop.wakesOn?.subjectTypes ?? [];

  return (
    kinds.some((kind) => commit.kinds.has(kind)) ||
    subjectTypes.some((type) => commit.subjectTypes.has(type)) ||
    (loop.wakesOn?.forgets === true && commit.hasForgotten)
  );
}

type RoundEnd =
  | { readonly kind: 'ended'; readonly wake: LoopWake }
  | { readonly kind: 'failed'; readonly error: unknown };

// Returns the error of work that failed, once the failure is reported.
async function runWork(loop: WorkerLoop, deps: LoopDeps, atMs: number): Promise<RoundEnd> {
  try {
    const ended = await loop.work(atMs, { closing: deps.closing, signal: deps.signal });

    // A round a hold kept from running neither failed nor succeeded.
    if (ended?.isWaiting !== true) {
      deps.onSuccess(loop.name);
    }

    return { kind: 'ended', wake: ended ?? { nextAtMs: null } };
  } catch (error) {
    await deps
      .onFailure({
        worker: loop.name,
        reason: describeError(error),
        error: toErrorFields(error),
      })
      .catch(() => {});

    return { kind: 'failed', error };
  }
}

async function waitAtMost(work: Promise<unknown>, timeoutMs: number, clock: Clock): Promise<void> {
  const timer = new AbortController();

  await Promise.race([work, clock.sleep(timeoutMs, timer.signal)]);

  timer.abort();
}
