import type { Decision, PolicyCall } from './types';

// Only the operator calls the headless host. The answer is async, as a policy that reads stored
// rules would be, and nothing runs before it arrives.
export function decideHeadlessCall(call: PolicyCall): Promise<Decision> {
  const decision: Decision =
    call.actor.role === 'operator'
      ? { kind: 'allow' }
      : { kind: 'deny', reason: `only the operator may call ${call.operation}` };

  return Promise.resolve(decision);
}
