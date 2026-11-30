import type { TasksContext } from '@heynixie/tasks/task';
import { withdrawDefinitionTaskInTransaction } from '@heynixie/tasks/task';
import type { RetireOneShot } from '@heynixie/triggers/source';
import { isReminderTriggerID } from '@heynixie/triggers/source';
import { writeOneShotSettle } from './write-one-shot-settle';

// The retireOneShot that the server passes the trigger core: the withdraw of the task and the
// trigger, then the settle of the definition's runtime change in force, when it has one. A reminder's
// trigger has no task and no change, and the reminders fold marks it fired.
export function makeRetireOneShot(context: TasksContext): RetireOneShot {
  return async (tx, definitionID, cause) => {
    if (isReminderTriggerID(definitionID)) {
      return;
    }

    await withdrawDefinitionTaskInTransaction(tx, context, definitionID);
    await writeOneShotSettle(tx, context, { definitionID, cause });
  };
}
