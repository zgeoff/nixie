import { JSON_OBJECT_SCHEMA } from '@heynixie/log/records';
import { effectNames, storedEffectNames } from '@heynixie/policy/rules';
import { z } from 'zod';

const ruleFormSchema = JSON_OBJECT_SCHEMA;
const effectsSchema = z.enum(storedEffectNames).array();
const toolSchema = z.object({ name: z.string(), effects: effectsSchema });
const connectionSchema = z.object({ tool: z.string(), account: z.string() });

// Only `ask_rule` is written now. The other two stay because the log keeps cards that hold them.
const askReasonSchema = z.enum(['ask_rule', 'narrow_allow', 'granting_tool']);

const changeSchema = z.object({
  ruleID: z.string(),
  before: ruleFormSchema.nullable(),
  after: ruleFormSchema.nullable(),
});

// Everything the owner approves: the job, each rule as it stands and as it will stand, and the
// tools whose calls may still ask. The card renders from it alone, and the approval writes it.
export const storedTaskRulesBodySchema = z.object({
  task: z.object({
    id: z.string(),
    name: z.string(),
    authorityHash: z.string(),
    tools: toolSchema.array(),
    connections: connectionSchema.array(),
  }),
  changes: changeSchema.array(),
  mayStillAsk: z.object({ tool: z.string(), reason: askReasonSchema }).array(),
  riskClass: z.enum(['always_ask', 'lifting']),
});

const currentToolSchema = toolSchema.extend({ effects: z.enum(effectNames).array() });

export const taskRulesBodySchema = storedTaskRulesBodySchema.extend({
  task: storedTaskRulesBodySchema.shape.task.extend({
    tools: currentToolSchema.array(),
  }),
});

export type TaskRulesBody = z.output<typeof storedTaskRulesBodySchema>;
