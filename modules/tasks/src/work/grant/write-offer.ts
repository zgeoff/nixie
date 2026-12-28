import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { findTaskID } from '../state/find-task-id.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { readOpenGrant } from './read-task-grant.ts';
import { toOfferedRules } from './to-offered-rules.ts';
import type { OfferedRules } from './to-offered-rules.ts';

// Has nixie ask the user once for what the task may do that no rule covers, on one card in place of any
// that waits for it, and says what the card asks. Null when none is due: the task starts as it is made,
// has no tools, or the user's rules allow all of it. The task works on meanwhile.
export async function writeOffer(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
  task: TaskItem,

  // that of the action which made the offer due
  ...[cause, probeCoverage = false]: [cause: readonly SubjectRef[], probeCoverage?: boolean]
): Promise<OfferedRules | null> {
  const rules = parts.options.rules;

  if (rules === null) {
    return null;
  }

  const grant = await readOpenGrant(tx, parts, task);

  const subject = { type: TASK_SUBJECT_TYPE, id: task.task_id };

  // A task outlives the one that started or changed it, so a pause or a forget of that one must not
  // reach the card. The card of the conversation's own task pops up there.
  const cardCause = findTaskID(cause) === undefined ? cause : [subject];

  const proposal = await rules.offer(tx.wired, subject, grant, cardCause, probeCoverage);

  return toOfferedRules(proposal);
}
