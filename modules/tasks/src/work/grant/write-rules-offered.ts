import type { WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { TasksScope } from '../../types.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { readTaskGrant } from './read-task-grant.ts';

const words = z.array(z.string());

export const offeredRules = z.object({
  changes: words,
  mayStillAsk: words,
  refused: words,
  elsewhere: z.string(),
});

// Offers the user the rules that would let a task run without asking, and says what they are, or null.
// It offers none without tools named, because the starter rules already cover reads and changes that can
// be undone, and a yes to every other tool at once would go unread.
export async function writeRulesOffered(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
): Promise<z.infer<typeof offeredRules> | null> {
  const rules = parts.options.rules;

  if (rules === undefined || task.definition.actions === null) {
    return null;
  }

  const grant = await readTaskGrant(tx, parts, task.task_id);

  if (grant?.startsLater !== true) {
    return null;
  }

  const proposal = await rules.offer(tx.wired, grant);

  return proposal === null
    ? null
    : {
        changes: [...proposal.changes],
        mayStillAsk: [...proposal.mayStillAsk],
        refused: [...proposal.refused],
        elsewhere: proposal.elsewhere,
      };
}
