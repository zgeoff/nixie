import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import { taskRuleWriteSchema } from './task-rules-answered-codec';

// a rule Undo left because it changed since the approval
const leftRuleSchema = z.object({ ruleID: z.string(), reason: z.literal('edited') });
const causeSchema = z.enum(['undefine', 'authority_changed', 'reused_id', 'repo_version', 'undo']);

// The rule changes that took a job's exceptions and allow rules back, each one a narrowing.
export const taskRulesTakenBackCodec = defineRecordCodec(
  'rules.task_rules_taken_back',
  z.object({
    taskID: z.string(),
    cause: causeSchema,

    // the approval that Undo reversed, null for any other cause
    proposalID: z.string().nullable(),
    written: taskRuleWriteSchema.array(),
    left: leftRuleSchema.array(),
  }),
);
