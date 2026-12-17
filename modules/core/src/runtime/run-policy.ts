import { describeError } from '../describe-error.ts';
import type { UntypedRule } from '../host/collect-rules.ts';
import type { Decision, PolicyCall } from '../types.ts';
import { parseDecision } from './parse-decision.ts';
import { STOPPED } from './run-prepare.ts';

// Asks the operation's rule for a decision. No rule, a throw, a late answer or anything but a
// decision denies; stop answers at once.
export async function runPolicy(
  rule: UntypedRule | undefined,
  call: PolicyCall<unknown>,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<Decision | typeof STOPPED> {
  if (rule === undefined) {
    return { kind: 'deny', reason: `no policy rule allows ${call.operation}` };
  }

  const late: Decision = { kind: 'deny', reason: `the policy took longer than ${timeoutMs} ms` };
  const answered = Promise.withResolvers<Decision | typeof STOPPED>();

  const onStop = () => {
    answered.resolve(STOPPED);
  };

  const timer = setTimeout(() => {
    answered.resolve(late);
  }, timeoutMs);

  signal.addEventListener('abort', onStop, { once: true });

  const startedMs = performance.now();

  void (async () => {
    try {
      const answer = await rule(call);

      // A timer cannot interrupt a rule that blocks the thread, so the deadline is checked again
      // when the rule returns.
      const tookMs = performance.now() - startedMs;
      const decision = tookMs > timeoutMs ? late : parseDecision(answer);

      answered.resolve(decision);
    } catch (error) {
      answered.resolve({ kind: 'deny', reason: `the policy failed: ${describeError(error)}` });
    }
  })();

  try {
    return await answered.promise;
  } finally {
    clearTimeout(timer);

    signal.removeEventListener('abort', onStop);
  }
}
