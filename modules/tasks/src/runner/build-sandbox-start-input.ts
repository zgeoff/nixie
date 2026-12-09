import { uniqueItems, wholeNumber } from '@heynixie/tools/definition';
import { z } from 'zod';
import { reportShapeKeywords } from '../report/check-report-shape';
import type { TaskStartBounds } from '../types';
import { buildModelChoiceSchema } from './build-model-choice-schema';
import type { SandboxStartInput } from './sandbox-start-schema';

const toolsSchema = uniqueItems(z.array(z.string()).max(50))
  .exactOptional()
  .describe(
    'Up to 50 tools you hold that the task may use, by the name in your tool list or ' +
      'the nixie name, such as ["web.search", "memory.recall"]. The task always gets ' +
      'task.list, task.message and task.report. Leave it out for those and time.now.',
  );

const skillsSchema = uniqueItems(z.array(z.string()).max(50))
  .exactOptional()
  .describe(
    'Up to 50 skills you hold that the task may read, by name, such as ["tide-tables"]. ' +
      'With any skill, the task also gets skill.read, skill.reload and skill.reload_all, so ' +
      'leave those out of tools. Leave it out for a task with no skills.',
  );

const reportShapeSchema = z
  .strictObject({
    properties: z
      .looseObject({})
      .describe(
        `The fields the report must hold, by name, each a JSON schema that takes only ${reportShapeKeywords.join(', ')}, such as { "price": { "type": "number" } }.`,
      ),
    required: z
      .array(z.string())
      .exactOptional()
      .describe(
        'The names of the fields the report must always hold. Leave it out to make ' +
          'every field optional.',
      ),
  })
  .exactOptional()
  .describe(
    'Fields the task must send with its report, beside its summary. nixie checks their ' +
      'shape, never that they are true. Leave it out for a summary only.',
  );

export function buildSandboxStartInput(bounds: TaskStartBounds): z.ZodType<SandboxStartInput> {
  const limits = bounds.limits;

  const model = buildModelChoiceSchema(
    bounds.models,
    'The model the task runs on. Leave it out for the usual one.',
  );

  const base = z.strictObject({
    runner: z
      .literal('sandbox')
      .exactOptional()
      .describe('The runner of the task, which has one value here. Leave it out.'),
    name: z
      .string()
      .min(1)
      .max(80)
      .describe('A short name for the task, up to 80 characters, such as "Garden plan".'),
    brief: z
      .string()
      .min(1)
      .max(8000)
      .describe(
        'Everything the task needs to do the work, up to 8,000 characters, because it sees ' +
          'only its brief and the messages it gets. Put the goal and what to report on the ' +
          'first line, because task.list shows only that line.',
      ),
    persona: z
      .enum(['default', 'none'])
      .exactOptional()
      .describe(
        'default for a task that speaks as you, or none for a task with no persona. Leave it ' +
          'out for your own persona.',
      ),
    memory: z
      .enum(['none', 'read', 'self_notes'])
      .exactOptional()
      .describe(
        'read gives the task your pinned memory, recall and the memory read tools, and none ' +
          'gives it none of them. self_notes is refused here, so to let a task write self-notes, ' +
          'use task.define. Leave it out for none.',
      ),
    log: z
      .enum(['own', 'conversation'])
      .exactOptional()
      .describe(
        "conversation lets the task read the conversation's log with log.read and " +
          'log.read_image, and own gives it only its own log. Leave it out for own.',
      ),
    tools: toolsSchema,
    skills: skillsSchema,
    report: z
      .enum(['wake', 'next_turn', 'none'])
      .exactOptional()
      .describe(
        'How the report reaches you: wake to wake you, next_turn to wait for your next ' +
          'turn, or none for no report. Leave it out for wake.',
      ),
    reportShape: reportShapeSchema,
    disposable: z
      .boolean()
      .exactOptional()
      .describe(
        'false for a task you will message again with more work, which you then close with ' +
          'task.close when you no longer need it. Leave it out for a task that closes once ' +
          'it reports.',
      ),
    limits: z
      .strictObject({
        turns: wholeNumber()
          .min(1)
          .exactOptional()
          .describe('The most turns the task may take, such as 20.'),
        dollars: z
          .number()
          .gt(0)
          .exactOptional()
          .describe('The most the task may spend on its model, in dollars, such as 2.5.'),
      })
      .exactOptional()
      .describe(formatLimits(limits)),
  });

  return model === null ? base : base.extend({ model: model.exactOptional() });
}

function formatLimits(limits: TaskStartBounds['limits']): string {
  const defaults = [
    limits.default.turns === null ? null : `${String(limits.default.turns)} turns`,
    limits.default.dollars === null ? null : `$${String(limits.default.dollars)}`,
  ].filter((part) => part !== null);

  const maxes = [
    limits.max.turns === null ? null : `${String(limits.max.turns)} turns`,
    limits.max.dollars === null ? null : `$${String(limits.max.dollars)}`,
  ].filter((part) => part !== null);

  return [
    'The most turns and model spend the task may use.',
    defaults.length === 0
      ? 'Leave it out for no limit on either.'
      : `Leave it out for ${defaults.join(' and ')}, with no limit on one that has no default.`,
    maxes.length === 0 ? null : `You can set at most ${maxes.join(' and ')}.`,
  ]
    .filter((part) => part !== null)
    .join(' ');
}
