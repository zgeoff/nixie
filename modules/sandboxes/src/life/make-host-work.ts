import type { Clock, NextWake, Scope, WorkerContext } from '@heynixie/kernel';
import type { SandboxRuntime } from '@heynixie/sandbox';
import { HOST_FIRST_WAIT_MS, HOST_LONGEST_WAIT_MS } from '../constants.ts';
import type { LateRuntime } from '../types.ts';
import type { RuntimeGate } from './create-runtime-gate.ts';

export interface HostWorkPlan {
  readonly late: LateRuntime;
  readonly gate: RuntimeGate;
  readonly clock: Clock;

  // Why nixie's sandboxes can't run on a host that enforces these kinds of network access, or null.
  readonly findIssue: (networks: SandboxRuntime['networks']) => string | null;
}

type HostWork = (context: Pick<WorkerContext<Scope>, 'closing' | 'signal'>) => Promise<NextWake>;

// The work of the worker that asks the sandbox host again until it answers and can hold nixie's
// sandboxes. Each failed round throws, so the page of what keeps failing shows the reason. A wrong
// setting is asked about again too, so nixie recovers once it is put right on the host.
export function makeHostWork(plan: HostWorkPlan): HostWork {
  const failures = { count: 0 };

  return async (context) => {
    const signal = context.signal;
    const extraWaitMs = pickExtraWaitMs(failures.count);

    if (!plan.gate.readIsOpen() && extraWaitMs > 0) {
      await plan.clock.sleep(extraWaitMs, context.closing);
    }

    if (plan.gate.readIsOpen() || context.closing.aborted) {
      return { nextAtMs: null };
    }

    try {
      const runtime = await plan.late.connect(signal);

      const issue = plan.findIssue(runtime.networks);

      if (issue !== null) {
        throw new Error(issue);
      }

      plan.gate.open(runtime);
    } catch (error) {
      if (!signal.aborted) {
        const reason = error instanceof Error ? error.message : String(error);

        failures.count += 1;

        plan.gate.writeReason(reason);
        throw error;
      }
    }

    return { nextAtMs: null };
  };
}

// A worker's back-off is one fixed wait, which is the first wait here, so a round adds the rest.
function pickExtraWaitMs(failedRounds: number): number {
  const waitMs = HOST_FIRST_WAIT_MS * 2 ** Math.max(failedRounds - 1, 0);

  return Math.min(waitMs, HOST_LONGEST_WAIT_MS) - HOST_FIRST_WAIT_MS;
}
