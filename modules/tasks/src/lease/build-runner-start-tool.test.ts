import { expect, test } from 'bun:test';
import { deriveJSONSchema } from '@heynixie/tools/definition';
import { z } from 'zod';
import { buildTaskRunnerRegistry } from '../runner/build-task-runner-registry';
import { defineRunnerStart } from '../runner/define-runner-start';
import { sandboxRunner } from '../runner/sandbox-runner';
import type { TaskRunnerDefinition } from '../runner/types';
import { buildMockTaskStartBounds } from '../test-utils/build-mock-task-start-bounds';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { buildRunnerStartTool } from './build-runner-start-tool';

async function setupTest() {
  const tasks = await startTestTasks();

  const secondRunner: TaskRunnerDefinition = {
    ...sandboxRunner,
    key: 'atc',
    start: defineRunnerStart({
      schema: z.strictObject({ runner: z.literal('atc'), name: z.string(), brief: z.string() }),
      describeInput: () =>
        z.strictObject({ runner: z.literal('atc'), name: z.string(), brief: z.string() }),
      declaration: {
        effects: ['coding_start'],
        destinations: [],
        amount: null,
        content: ['name', 'brief'],
        results: {},
      },
      storesBuiltOptions: false,
      plan: () => Promise.resolve({ status: 'refused', sentence: 'not planned in this test' }),
      encodeOptions: () => ({}),
    }),
  };

  return {
    // the default sandbox runner and a second runner that a start can pick
    twoRunnersContext: {
      ...tasks.context,
      runners: buildTaskRunnerRegistry({
        definitions: [sandboxRunner, secondRunner],
        defaultRunner: sandboxRunner,
      }),
    },
  };
}

test("it advertises a second runner's start as a tool of its own under its own name, with that runner's input", async () => {
  const ctx = await setupTest();

  const tool = buildRunnerStartTool(
    ctx.twoRunnersContext,
    { hopLimit: 20, ownerName: 'the owner' },
    buildMockTaskStartBounds(),
    { name: 'atc.start', description: 'Starts an atc task.', runner: 'atc' },
  );

  expect([tool.name, deriveJSONSchema(tool.input, 'input'), tool.variants]).toStrictEqual([
    'atc.start',
    {
      type: 'object',
      properties: {
        runner: { type: 'string', const: 'atc' },
        name: { type: 'string' },
        brief: { type: 'string' },
      },
      required: ['runner', 'name', 'brief'],
      additionalProperties: false,
    },
    undefined,
  ]);
});
