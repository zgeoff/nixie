import type { Clock } from '@zgeoff/std';
import type { MemoryKillRead } from '../types.ts';

export interface SandboxWatch {
  // Aborts once the guest has been quiet and its sandbox answers no more.
  readonly lost: AbortSignal;

  // The guest sent something, so its sandbox works.
  readonly noteFrame: () => void;
  readonly stop: () => void;
}

type ReadKills = (signal: AbortSignal) => Promise<MemoryKillRead>;

export interface SandboxWatchPlan {
  readonly readKills: ReadKills;
  readonly clock: Clock;

  // The request's own, which ends the watch: the wait for a stopped guest has its own limit.
  readonly signal: AbortSignal;
}

// A model can think in silence for minutes, so silence alone never ends a request. After each quiet
// minute the watch reads the sandbox's kill count, which only a sandbox that works can answer.
export function startSandboxWatch(plan: SandboxWatchPlan): SandboxWatch {
  const lost = new AbortController();
  const ended = new AbortController();

  const guest = { isQuiet: true };

  void runWatch({
    readKills: plan.readKills,
    clock: plan.clock,
    guest,
    lost,
    ended: AbortSignal.any([ended.signal, plan.signal]),
  });

  return {
    lost: lost.signal,
    noteFrame: () => {
      guest.isQuiet = false;
    },
    stop: () => {
      ended.abort();
    },
  };
}

interface WatchRun {
  readonly readKills: ReadKills;
  readonly clock: Clock;
  readonly guest: { isQuiet: boolean };
  readonly lost: AbortController;
  readonly ended: AbortSignal;
}

const QUIET_MS = 60_000;

async function runWatch(run: WatchRun): Promise<void> {
  while (!run.lost.signal.aborted) {
    run.guest.isQuiet = true;

    await run.clock.sleep(QUIET_MS, run.ended);

    if (run.ended.aborted) {
      return;
    }

    if (run.guest.isQuiet) {
      const hasAnswered = await probeSandbox(run);

      // A frame can come, or the request end, while the sandbox is asked.
      if (!hasAnswered && run.guest.isQuiet && !run.ended.aborted) {
        run.lost.abort();
      }
    }
  }
}

async function probeSandbox(run: WatchRun): Promise<boolean> {
  const limit = new AbortController();

  const over = AbortSignal.any([limit.signal, run.ended]);

  try {
    return await Promise.race([probeKillRead(run.readKills, over), waitForLimit(run.clock, over)]);
  } finally {
    limit.abort();
  }
}

async function probeKillRead(readKills: ReadKills, signal: AbortSignal): Promise<boolean> {
  try {
    const read = await readKills(signal);

    return read.kind !== 'failed';
  } catch {
    return false;
  }
}

// Long enough for a busy sandbox to start one command.
const ANSWER_WAIT_MS = 10_000;

async function waitForLimit(clock: Clock, signal: AbortSignal): Promise<false> {
  await clock.sleep(ANSWER_WAIT_MS, signal);

  return false;
}
