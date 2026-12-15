import type { Decision, Policy, PolicyAttempt } from '../types.ts';
import { toMessage } from './to-message.ts';

type PolicyResult =
  | { ok: true; decision: Decision; reason: string }
  | { ok: false; reason: string };

// A policy that throws fails the step like a handler error, so the run halts with a receipt.
export function runPolicy(policy: Policy, attempt: PolicyAttempt): PolicyResult {
  try {
    const verdict = policy(attempt);

    return typeof verdict === 'string'
      ? { ok: true, decision: verdict, reason: `policy: ${verdict}` }
      : { ok: true, ...verdict };
  } catch (error) {
    return { ok: false, reason: `policy failed: ${toMessage(error)}` };
  }
}
