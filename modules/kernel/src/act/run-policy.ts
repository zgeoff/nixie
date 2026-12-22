import type { Clock, Policy, PolicyInput, Ruling, WiredRead } from '../types.ts';
import { describeError } from './describe-error.ts';
import { parseRuling } from './parse-ruling.ts';
import type { PolicyFault } from './types.ts';

export interface PolicyRun {
  readonly policy: Policy;
  readonly wired: WiredRead;
  readonly input: PolicyInput;
  readonly clock: Clock;
  readonly timeoutMs: number;
  readonly signal: AbortSignal;
}

export const POLICY_STOPPED = { kind: 'stopped' } as const;

// Asks the policy for a ruling. A throw, a late answer or anything but a ruling is a fault, which
// the caller keeps apart from a deny; a stop answers at once.
export async function runPolicy(
  run: PolicyRun,
): Promise<Ruling | PolicyFault | typeof POLICY_STOPPED> {
  const late: PolicyFault = {
    kind: 'fault',
    reason: `the policy took longer than ${run.timeoutMs} ms`,
  };

  const answered = Promise.withResolvers<Ruling | PolicyFault | typeof POLICY_STOPPED>();

  const timer = new AbortController();

  const onStop = () => {
    answered.resolve(POLICY_STOPPED);
  };

  run.signal.addEventListener('abort', onStop, { once: true });

  if (run.signal.aborted) {
    onStop();
  }

  void (async () => {
    await run.clock.sleep(run.timeoutMs, timer.signal);

    answered.resolve(late);
  })();

  const startedAtMs = run.clock.now();

  void (async () => {
    try {
      const answer: unknown = await run.policy(run.wired, run.input);

      // A timer cannot interrupt a policy that blocks the thread, so the deadline is checked
      // again when the policy returns.
      const ruling = run.clock.now() - startedAtMs > run.timeoutMs ? late : parseRuling(answer);

      answered.resolve(ruling);
    } catch (error) {
      answered.resolve({ kind: 'fault', reason: `the policy failed: ${describeError(error)}` });
    }
  })();

  try {
    return await answered.promise;
  } finally {
    timer.abort();
    run.signal.removeEventListener('abort', onStop);
  }
}
