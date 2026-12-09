import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const taskRuleWriteSchema = z.object({
  ruleID: z.string(),

  // the hash of the rule the change put in force, null for a removal
  hash: z.string().nullable(),
  changeID: z.string(),
});

const approvedWriteSchema = taskRuleWriteSchema.extend({
  hash: z.string(),
  revision: z.int().positive(),
  change: z.enum(['except_added', 'allow_added']),
});

// An approval of a job's rule changes. Each write names the revision it left the rule at, so Undo
// reverses only a rule that nothing changed since.
export const taskRulesAnsweredCodec = defineRecordCodec(
  'rules.task_rules_answered',
  z.object({
    proposalID: z.string(),
    taskID: z.string(),
    authorityHash: z.string(),
    identityID: z.string().exactOptional(),
    written: approvedWriteSchema.array(),
  }),
);
