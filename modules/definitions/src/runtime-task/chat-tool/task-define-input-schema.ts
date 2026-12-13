import { toolTriggerSchema } from '@heynixie/contract';
import { z } from 'zod';
import { taskContextSchema } from '../../task/definition-only-schema';

export const taskDefineInputSchema = z.strictObject({
  definitionID: z
    .string()
    .min(1)
    .max(64)
    .optional()
    .describe(
      'The ID of a definition to replace, as task.list_definitions shows it, such as ' +
        'garden-plan. Leave it out for a new definition, whose ID comes from its name.',
    ),
  name: z.string().min(1).describe('A short name for the task, such as "Garden plan".'),
  brief: z.string().min(1).describe('Everything the task needs to do its work on each run.'),
  context: taskContextSchema
    .optional()
    .describe(
      'Use continuing to resume the task’s previous conversation across runs. ' +
        'Use fresh or leave it out to start a new conversation each run.',
    ),
  trigger: toolTriggerSchema,
  model: z
    .string()
    .optional()
    .describe('A task model name from model.list. Leave it out for the usual one.'),
  persona: z
    .enum(['default', 'none'])
    .optional()
    .describe(
      'default for a task that speaks as you, or none for a task with no persona. Leave it out ' +
        'for default.',
    ),
  memory: z
    .enum(['none', 'read', 'self_notes'])
    .optional()
    .describe(
      'read gives the task your pinned memory, recall and the memory read tools, self_notes ' +
        'also lets it write self-notes, and none gives it none of them. Leave it out for none.',
    ),
  tools: z
    .array(z.string())
    .optional()
    .describe(
      'The tools the task may use beside task.list, task.message and task.report, which every ' +
        'task gets, by the nixie name or the name in your tool list, such as ["web.fetch"]. ' +
        'Leave it out for time.now alone.',
    ),
  connections: z
    .array(z.string())
    .optional()
    .describe(
      'The connections the task may use, by the IDs that a tool takes in connection, such as ' +
        '["g4h7k2m9qa"]. Leave it out to let it use every connection you can use now.',
    ),
  report: z
    .enum(['wake', 'next_turn', 'none'])
    .optional()
    .describe(
      'How each report reaches you: wake to wake you, next_turn to wait for your next turn, ' +
        'or none for no report. Leave it out for next_turn.',
    ),
});

// What the call holds once the host resolved its connections: the short IDs each connector tool is
// pinned to, in place of the list the model wrote, so the approval covers the pins that get saved.
const namedSchema = z.array(z.string());
const pinsSchema = z.record(z.string(), namedSchema);

export const resolvedTaskDefineInputSchema = taskDefineInputSchema.extend({
  connections: z.union([namedSchema, pinsSchema]).optional(),
});

export const taskUndefineInputSchema = z.strictObject({
  definitionID: z
    .string()
    .min(1)
    .describe(
      'The ID of the definition to remove, as task.list_definitions shows it, such as ' +
        'garden-plan.',
    ),
});
