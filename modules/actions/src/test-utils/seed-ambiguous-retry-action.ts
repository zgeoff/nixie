import type { ActionConnector } from '@heynixie/connectors/connector';
import { claimLease } from '@heynixie/tasks/runner';
import type { TasksContext } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import { runActionAttempt } from '../action/run-action-attempt';
import type { ActionRow } from '../types';
import type { AllowedCallSeed } from './build-mock-allowed-call';
import { readTestAction } from './read-test-action';
import { seedAction } from './seed-action';

const connector: ActionConnector = {
  run: () => Promise.resolve({ kind: 'ambiguous', reason: 'timed out' }),
  reconcile: { kind: 'idempotency_key', where: 'header', keptForMs: 86_400_000 },
};

// An action whose first attempt may have happened, and that waits for an automatic retry with the
// same key.
export async function seedAmbiguousRetryAction(
  context: TasksContext,
  input: AllowedCallSeed,
): Promise<ActionRow> {
  const queued = await seedAction(context, input);

  const lease = await claimLease(context, {
    kind: 'action',
    holder: 'seed',
    durationMs: 60_000,
    readCandidate: () => Promise.resolve({ workID: queued.action_id, taskID: queued.task_id }),
  });

  invariant(lease);

  await runActionAttempt(context, lease, {
    connectors: new Map([[queued.tool, connector]]),
    leaseMs: 60_000,
  });

  const action = await readTestAction(context.log.writer, queued.action_id);

  invariant(action.status === 'pending' && action.unknown_streak === 1);

  return action;
}
