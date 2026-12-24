import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { TASK_RULE_WRITTEN_KIND } from '../grant/constants.ts';

const storedTaskRule = z.object({
  taskType: z.string(),
  taskID: z.string(),

  // the approved card's action
  actionID: z.string(),
  change: z.enum(['added', 'excepted']),
  version: z.int().positive(),

  // how many except blocks the card added at the end of the rule
  blocks: z.int().nonnegative(),
});

type TaskRuleClear = z.output<typeof storedTaskRule>;

// The one reader of what a yes to a task's card did to a rule.
export function parseTaskRuleClear(clear: JsonObject): TaskRuleClear {
  return parseStored(TASK_RULE_WRITTEN_KIND, storedTaskRule, clear);
}
