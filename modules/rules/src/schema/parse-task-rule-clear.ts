import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { TASK_RULE_WRITTEN_KIND } from '../grant/constants.ts';

const storedTaskRule = z.object({
  taskType: z.string(),
  taskID: z.string(),

  // the approved card's action
  actionID: z.string(),

  // taken-out: this version only took the card's change out of the rule again
  change: z.enum(['added', 'excepted', 'taken-out']),
  version: z.int().positive(),

  // how many except blocks the card added at the end of the rule
  blocks: z.int().nonnegative(),

  // whether you had changed another of its blocks by the time of a trim
  leavesSome: z.boolean().default(false),
});

type TaskRuleClear = z.output<typeof storedTaskRule>;

// The one reader of what a yes to a grant's card did to a rule.
export function parseTaskRuleClear(clear: JsonObject): TaskRuleClear {
  return parseStored(TASK_RULE_WRITTEN_KIND, storedTaskRule, clear);
}
