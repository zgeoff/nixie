import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { TasksScope } from '../../types.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { readTaskGrant } from './read-task-grant.ts';

const words = z.array(z.string());

export const offeredRules = z.object({ changes: words, mayStillAsk: words, refused: words });

// The rules that would let a task run without asking, for one that runs more than once and was given
// tools by name, or null. The starter rules already let any other task read and make changes that can be
// undone, and a yes to every other tool at once would go unread.
export async function readOfferedRules(
  tx: ReadTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
): Promise<z.infer<typeof offeredRules> | null> {
  const rules = parts.options.rules;

  if (rules === undefined || task.definition.actions === null) {
    return null;
  }

  const grant = await readTaskGrant(tx, parts, task.task_id);

  if (grant?.runsAgain !== true) {
    return null;
  }

  const proposal = await rules.readProposal(tx.wired, grant);

  return proposal.changes.length === 0
    ? null
    : {
        changes: [...proposal.changes],
        mayStillAsk: [...proposal.mayStillAsk],
        refused: [...proposal.refused],
      };
}
