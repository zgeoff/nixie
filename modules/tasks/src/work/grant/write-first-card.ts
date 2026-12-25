import type { WriteTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { probeCovered } from './probe-covered.ts';
import { readDefinedGrant } from './read-defined-grant.ts';
import { toOfferedRules } from './to-offered-rules.ts';
import type { OfferedRules } from './to-offered-rules.ts';
import { writeCardSet } from './write-card-set.ts';

// Has nixie ask the user once for all that a task may do, in place of any card that waits for it, and
// says what the card asks. The task waits for the answer. Null when it needs no card: it starts now, it
// names no tool, the user's rules allow all of it, or the yes to its starter covers it.
export async function writeFirstCard(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
): Promise<OfferedRules | null> {
  const rules = parts.options.rules;

  if (rules === undefined) {
    return null;
  }

  const isCovered = await probeCovered(tx, task);

  if (isCovered && task.is_ongoing === 1) {
    await writeCardSet(tx, parts, task, 'covered');

    return null;
  }

  const grant = await readDefinedGrant(tx, parts, task, {
    definition: task.definition,
    agreed: null,
  });

  const proposal = await rules.offer(tx.wired, grant);

  const card = proposal === null ? 'none' : 'waiting';

  await writeCardSet(tx, parts, task, card);

  return toOfferedRules(proposal);
}
