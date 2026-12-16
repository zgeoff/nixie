import type { Actor, Decision, OperationName } from './types';

// Only the operator calls the headless host. The answer is async, as a policy that reads stored
// rules would be, and nothing runs before it arrives.
export function decideHeadlessCall(actor: Actor, operation: OperationName): Promise<Decision> {
  const decision: Decision =
    actor.role === 'operator'
      ? { kind: 'allow' }
      : { kind: 'deny', reason: `only the operator may call ${operation}` };

  return Promise.resolve(decision);
}
