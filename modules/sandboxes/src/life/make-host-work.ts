import type { Clock, NextWake, Scope, WorkerContext } from '@heynixie/kernel';
import type { SandboxRuntime } from '@heynixie/sandbox';
import { HOST_FIRST_WAIT_MS, HOST_LONGEST_WAIT_MS, PING_EVERY_MS } from '../constants.ts';
import type { LateRuntime } from '../types.ts';
import type { HostState } from './create-host-state.ts';
import { pingHost } from './ping-host.ts';
import { toReason } from './to-reason.ts';

export interface HostWorkPlan {
  readonly state: HostState;

  // Null for a runtime whose host answered before nixie started.
  readonly late: LateRuntime | null;
  readonly clock: Clock;

  // Runs once a late host first answers.
  readonly onConnected: (runtime: SandboxRuntime) => void;
}

interface PastRounds {
  // In a row, up to now.
  failedRounds: number;
  askedAtMs: number | null;
}

type HostWork = (context: Pick<WorkerContext<Scope>, 'closing' | 'signal'>) => Promise<NextWake>;

// The worker that asks the host each minute, and soon after another call finds it silent. A failed
// round throws, so its reason shows. A wrong setting is asked about again too, so nixie recovers once
// it is put right on the host.
export function makeHostWork(plan: HostWorkPlan): HostWork {
  const past: PastRounds = { failedRounds: 0, askedAtMs: null };

  return async (context) => {
    await waitForTurn(plan, past, context.closing);

    if (context.closing.aborted) {
      return { nextAtMs: null };
    }

    past.askedAtMs = plan.clock.now();

    try {
      await askHost(plan, context.signal);
    } catch (error) {
      // A stop ends the call, which says nothing of the host.
      if (context.signal.aborted) {
        return { nextAtMs: null };
      }

      past.failedRounds += 1;
      throw error;
    }

    past.failedRounds = 0;

    // The next round starts now, and waits for its own turn, which a silence cuts short.
    return { nextAtMs: plan.clock.now() + HOST_FIRST_WAIT_MS };
  };
}

async function waitForTurn(
  plan: HostWorkPlan,
  past: Readonly<PastRounds>,
  closing: AbortSignal,
): Promise<void> {
  if (past.failedRounds > 0) {
    await waitFor(plan.clock, pickExtraWaitMs(past.failedRounds), closing);

    return;
  }

  if (past.askedAtMs === null) {
    return;
  }

  const waitMs = past.askedAtMs + PING_EVERY_MS - plan.clock.now();

  await waitFor(plan.clock, waitMs, AbortSignal.any([closing, plan.state.readSilence()]));

  if (!plan.state.readHost().isReady) {
    await waitFor(plan.clock, HOST_FIRST_WAIT_MS, closing);
  }
}

async function waitFor(clock: Clock, waitMs: number, signal: AbortSignal): Promise<void> {
  if (waitMs > 0) {
    await clock.sleep(waitMs, signal);
  }
}

// A worker's back-off is one fixed wait, which is the first wait here, so a round adds the rest.
function pickExtraWaitMs(failedRounds: number): number {
  const waitMs = HOST_FIRST_WAIT_MS * 2 ** (failedRounds - 1);

  return Math.min(waitMs, HOST_LONGEST_WAIT_MS) - HOST_FIRST_WAIT_MS;
}

async function askHost(plan: HostWorkPlan, signal: AbortSignal): Promise<void> {
  const runtime = plan.state.getRuntime();

  if (runtime !== null) {
    await pingHost(plan.state, runtime, plan.clock);

    return;
  }

  if (plan.late === null) {
    return;
  }

  try {
    const connected = await plan.late.connect(signal);

    plan.state.setRuntime(connected);
    plan.onConnected(connected);
    plan.state.recordAnswer(plan.clock.now());
  } catch (error) {
    if (!signal.aborted) {
      plan.state.recordSilence(toReason(error));
    }

    throw error;
  }
}
