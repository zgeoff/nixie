import type { Lease } from '@heynixie/tasks/runner';
import type { TasksContext } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import { claimAction } from '../action/claim-action';

export interface TestActionClaim {
  readonly holder: string;
  readonly leaseMs: number;
}

export async function claimTestAction(
  context: TasksContext,
  request: TestActionClaim,
): Promise<Lease> {
  const lease = await claimAction(context, request);

  invariant(lease);

  return lease;
}
