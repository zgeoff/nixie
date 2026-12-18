import { describeError } from '../act/describe-error.ts';
import type { Clock, WorkerPassEnd } from '../types.ts';
import { createWaker } from '../wake/create-waker.ts';
import type { CommitWakes } from '../wake/types.ts';
import { pickSleepMs } from './workers/pick-sleep-ms.ts';

export interface WorkerLoop {
  readonly name: string;
  readonly everyMs: number;

  // everyMs by default.
  readonly backOffMs?: number;
  readonly wakesOnCommit?: boolean;
  readonly wakesOthersAtEnd?: boolean;
  readonly pass: (atMs: number, signal: AbortSignal) => Promise<WorkerPassEnd | void>;
}

export interface WorkerFailure {
  readonly worker: string;
  readonly reason: string;
}

interface StoppedLoops {
  readonly abandoned: readonly string[];
  readonly held: boolean;
}

export interface WorkerLoops {
  // Stops every loop and waits up to timeoutMs on the clock for the passes still running. Then it
  // closes the fence, so no pass starts another transaction, and waits up to timeoutMs more for the
  // transactions still open. Returns the passes still running, and whether one still holds the store.
  readonly stop: (timeoutMs: number) => Promise<StoppedLoops>;
}

// Open until the host's stop gives up on its worker passes; from then a pass's write is refused.
// It counts the transactions worker passes hold open, so stop knows whether the store is still held.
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
}

// Runs each loop's pass at once, then again after everyMs, at the due time the pass returned or at
// a commit that wakes it, whichever comes first, until stop. A pass that fails is reported and the
// loop goes on after its back-off; a report that throws is dropped, so it can't end the loop.
export function startWorkerLoops(loops: readonly WorkerLoop[], deps: WorkerLoopsDeps): WorkerLoops {
  const controller = new AbortController();
  const running = new Set<string>();

  const done = Promise.all(
    loops.map((loop) => runLoop(loop, { ...deps, signal: controller.signal, running })),
  );

  return {
    stop: async (timeoutMs) => {
      controller.abort();

      await waitAtMost(done, timeoutMs, deps.clock);

      deps.fence.close();

      await waitAtMost(deps.fence.waitUntilFree(), timeoutMs, deps.clock);

      // A pass that just let go of the store ends a few promise steps later; let them run first.
      await new Promise((resolve) => {
        setImmediate(resolve);
      });

      return { abandoned: [...running], held: deps.fence.isHeld() };
    },
  };
}

interface LoopDeps extends WorkerLoopsDeps {
  readonly signal: AbortSignal;
  readonly running: Set<string>;
}

async function runLoop(loop: WorkerLoop, deps: LoopDeps): Promise<void> {
  const waker = createWaker();
  const backOffMs = loop.backOffMs ?? loop.everyMs;
  const pass = { hasAppended: false };

  const endListening = deps.wakes.listen((writer) => {
    if (writer === loop.name) {
      pass.hasAppended = true;
    } else if (loop.wakesOnCommit === true) {
      waker.wake();
    }
  });

  while (!deps.signal.aborted) {
    const atMs = deps.clock.now();

    // Drops the wakes so far: this pass reads what those transactions committed.
    waker.arm();

    pass.hasAppended = false;

    deps.running.add(loop.name);

    const release = loop.wakesOthersAtEnd === true ? deps.wakes.hold(loop.name) : null;

    const ended = await runPass(loop, deps, atMs);

    release?.();
    deps.running.delete(loop.name);

    if (ended === null) {
      await deps.clock.sleep(backOffMs, deps.signal);

      continue;
    }

    const sleepMs = pickSleepMs({
      everyMs: loop.everyMs,
      backOffMs,
      atMs,
      nowMs: deps.clock.now(),
      nextAtMs: ended.nextAtMs,
      hasAppended: pass.hasAppended,
    });

    if (sleepMs > 0) {
      await deps.clock.sleep(sleepMs, AbortSignal.any([deps.signal, waker.arm()]));
    }
  }

  endListening();
}

// Returns null for a pass that failed, once the failure is reported.
async function runPass(
  loop: WorkerLoop,
  deps: LoopDeps,
  atMs: number,
): Promise<WorkerPassEnd | null> {
  try {
    const ended = await loop.pass(atMs, deps.signal);

    return ended ?? { nextAtMs: null };
  } catch (error) {
    await deps.onFailure({ worker: loop.name, reason: describeError(error) }).catch(() => {});

    return null;
  }
}

async function waitAtMost(work: Promise<unknown>, timeoutMs: number, clock: Clock): Promise<void> {
  const timer = new AbortController();

  await Promise.race([work, clock.sleep(timeoutMs, timer.signal)]);

  timer.abort();
}
