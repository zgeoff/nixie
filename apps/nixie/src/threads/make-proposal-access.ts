import type { CreateTasksOptions } from '@heynixie/tasks';
import { findAskingThread } from '@heynixie/threads';
import type { HasStartedTask } from './make-started-task-check.ts';

export type MayInspectProposals = NonNullable<CreateTasksOptions['mayInspectProposals']>;

export interface ProposalAccessNeeds {
  readonly userIDs: readonly string[];
  readonly hasStartedTask: HasStartedTask;
}

// Whose open proposals a caller may list beside its own: you those of every task, and any other work
// those of the tasks it asked for.
export function makeProposalAccess(needs: ProposalAccessNeeds): MayInspectProposals {
  return (wired, caller, task) => {
    const asking = findAskingThread(caller.cause);

    return asking === null
      ? Promise.resolve(needs.userIDs.includes(caller.actor.id))
      : needs.hasStartedTask(wired, asking, task.id);
  };
}
