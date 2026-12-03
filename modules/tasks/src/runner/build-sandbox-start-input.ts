import type { JSONObject } from '@heynixie/log/records';
import { reportShapeKeywords } from '../report/check-report-shape';
import type { TaskStartBounds } from '../types';
import { buildModelChoiceSchema } from './build-model-choice-schema';

export function buildSandboxStartInput(bounds: TaskStartBounds): JSONObject {
  const limits = bounds.limits;

  const model = buildModelChoiceSchema(
    bounds.models,
    'The model the task runs on. Leave it out for the usual one.',
  );

  return {
    type: 'object',
    properties: {
      runner: {
        type: 'string',
        const: 'sandbox',
        description: 'The runner of the task, which has one value here. Leave it out.',
      },
      name: {
        type: 'string',
        minLength: 1,
        maxLength: 80,
        description: 'A short name for the task, up to 80 characters, such as "Garden plan".',
      },
      brief: {
        type: 'string',
        minLength: 1,
        maxLength: 8000,
        description:
          'Everything the task needs to do the work, up to 8,000 characters, because it sees ' +
          'only its brief and the messages it gets. Put the goal and what to report on the ' +
          'first line, because task.list shows only that line.',
      },
      ...(model === null ? {} : { model }),
      persona: {
        type: 'string',
        enum: ['default', 'none'],
        description:
          'default for a task that speaks as you, or none for a task with no persona. Leave it ' +
          'out for your own persona.',
      },
      memory: {
        type: 'string',
        enum: ['none', 'read', 'self_notes'],
        description:
          'read gives the task your pinned memory, recall and the memory read tools, and none ' +
          'gives it none of them. self_notes is refused here, so to let a task write self-notes, ' +
          'use task.define. Leave it out for none.',
      },
      log: {
        type: 'string',
        enum: ['own', 'conversation'],
        description:
          "conversation lets the task read the conversation's log with log.read and " +
          'log.read_image, and own gives it only its own log. Leave it out for own.',
      },
      tools: {
        type: 'array',
        items: { type: 'string' },
        uniqueItems: true,
        maxItems: 50,
        description:
          'Up to 50 tools you hold that the task may use, by the name in your tool list or ' +
          'the nixie name, such as ["web.search", "memory.recall"]. The task always gets ' +
          'task.list, task.message and task.report. Leave it out for those and time.now.',
      },
      report: {
        type: 'string',
        enum: ['wake', 'next_turn', 'none'],
        description:
          'How the report reaches you: wake to wake you, next_turn to wait for your next ' +
          'turn, or none for no report. Leave it out for wake.',
      },
      reportShape: {
        type: 'object',
        properties: {
          properties: {
            type: 'object',
            description: `The fields the report must hold, by name, each a JSON schema that takes only ${reportShapeKeywords.join(', ')}, such as { "price": { "type": "number" } }.`,
          },
          required: {
            type: 'array',
            items: { type: 'string' },
            description:
              'The names of the fields the report must always hold. Leave it out to make ' +
              'every field optional.',
          },
        },
        required: ['properties'],
        additionalProperties: false,
        description:
          'Fields the task must send with its report, beside its summary. nixie checks their ' +
          'shape, never that they are true. Leave it out for a summary only.',
      },
      disposable: {
        type: 'boolean',
        description:
          'false for a task you will message again with more work, which you then close with ' +
          'task.close when you no longer need it. Leave it out for a task that closes once ' +
          'it reports.',
      },
      limits: {
        type: 'object',
        properties: {
          turns: {
            type: 'integer',
            minimum: 1,
            description: 'The most turns the task may take, such as 20.',
          },
          dollars: {
            type: 'number',
            exclusiveMinimum: 0,
            description: 'The most the task may spend on its model, in dollars, such as 2.5.',
          },
        },
        additionalProperties: false,
        description: formatLimits(limits),
      },
    },
    required: ['name', 'brief'],
    additionalProperties: false,
  };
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
