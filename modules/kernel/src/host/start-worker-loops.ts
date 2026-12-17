import { describeError } from '../act/describe-error.ts';
import type { Clock } from '../types.ts';

export interface WorkerLoop {
  readonly name: string;
  readonly everyMs: number;
  readonly pass: (atMs: number, signal: AbortSignal) => Promise<void>;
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

// Runs each loop's pass at once, then every everyMs, until stop. A pass that fails is reported and
// the loop goes on; a report that throws is dropped, so it can't end the loop.
export function startWorkerLoops(
  loops: readonly WorkerLoop[],
  clock: Clock,
  fence: WorkerFence,
  onFailure: (failure: WorkerFailure) => Promise<void>,
): WorkerLoops {
  const controller = new AbortController();
  const running = new Set<string>();

  const done = Promise.all(
    loops.map((loop) => runLoop(loop, { clock, signal: controller.signal, running, onFailure })),
  );

  return {
    stop: async (timeoutMs) => {
      controller.abort();

      await waitAtMost(done, timeoutMs, clock);

      fence.close();

      await waitAtMost(fence.waitUntilFree(), timeoutMs, clock);

      // A pass that just let go of the store ends a few promise steps later; let them run first.
      await new Promise((resolve) => {
        setImmediate(resolve);
      });

      return { abandoned: [...running], held: fence.isHeld() };
    },
  };
}

interface LoopDeps {
  readonly clock: Clock;
  readonly signal: AbortSignal;
  readonly running: Set<string>;
  readonly onFailure: (failure: WorkerFailure) => Promise<void>;
}

async function runLoop(loop: WorkerLoop, deps: LoopDeps): Promise<void> {
  while (!deps.signal.aborted) {
    deps.running.add(loop.name);

    try {
      await loop.pass(deps.clock.now(), deps.signal);
    } catch (error) {
      await deps.onFailure({ worker: loop.name, reason: describeError(error) }).catch(() => {});
    }

    deps.running.delete(loop.name);

    await deps.clock.sleep(loop.everyMs, deps.signal);
  }
}

async function waitAtMost(work: Promise<unknown>, timeoutMs: number, clock: Clock): Promise<void> {
  const timer = new AbortController();

  await Promise.race([work, clock.sleep(timeoutMs, timer.signal)]);

  timer.abort();
}
