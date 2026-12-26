// Nobody could rule on a send's attempt, because the policy or the action's impact failed. Thrown in
// the check's transaction, so it rolls back with no ruling recorded and no attempt counted.
export class PolicyFaultError extends Error {
  constructor(reason: string) {
    super(reason);

    this.name = 'PolicyFaultError';
  }
}
