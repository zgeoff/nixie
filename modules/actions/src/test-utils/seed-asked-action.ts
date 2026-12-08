import { withWriteTransaction } from '@heynixie/log/records';
import { writeActionProposal } from '@heynixie/policy/action';
import type { TasksContext } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import type { AllowedCall } from '../types';

// Asks the owner about a call instead of queueing it: writes the action proposal that the call
// would hold, and returns the short ID the model reads. The call carries its call record.
export function seedAskedAction(
  context: TasksContext,
  call: AllowedCall,
): Promise<{ readonly shortID: string }> {
  invariant(call.callSequence !== undefined, 'a call that asks has its call record');

  const callSequence = call.callSequence;

  return withWriteTransaction(context.log.writer, async (tx) => ({
    shortID: await writeActionProposal(
      tx,
      { log: context.log, clock: context.clock, definitions: context.definitions },
      {
        definitions: context.definitions(),
        thread: call.step.lease.workID,
        callSequence,
        tool: call.tool,
        effects: call.effects ?? [],
        cause: 'always_ask',
        input: call.arguments,
        destinations: call.destinations ?? [],
        content: call.content ?? [],
        deadlineAt: call.deadlineAt ?? null,
        actionHash: call.actionHash,
        ...(call.expectURL === undefined ? {} : { expectURL: call.expectURL }),
        ...(call.expectWindow === undefined ? {} : { expectWindow: call.expectWindow }),
        stepKey: call.step.stepKey,
      },
    ),
  }));
}
