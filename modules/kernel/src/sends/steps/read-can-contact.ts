import { canReachOperation } from '../../act/can-reach-operation.ts';
import { readActionFacts } from '../../act/read-action-facts.ts';
import { readStoppedCause } from '../../act/read-stopped-cause.ts';
import { readActorHold } from '../../holds/read-actor-hold.ts';
import type { KernelContext, KernelReadTx } from '../../kernel-parts.ts';
import type { ActionID } from '../../types.ts';

// A person can still settle an earlier attempt even when the actor can no longer contact the service.
export async function readCanContact(
  ktx: KernelReadTx,
  context: KernelContext,
  actionID: ActionID,
): Promise<boolean> {
  const action = await readActionFacts(ktx, actionID);

  if (action === null || (await readActorHold(ktx, context, action)) !== null) {
    return false;
  }

  if (action.work === undefined) {
    return true;
  }

  const installed = context.operations.get(action.operation);

  return (
    installed !== undefined &&
    canReachOperation(context, action.work.caller, installed) &&
    (await readStoppedCause(ktx, action.cause)) === null
  );
}
