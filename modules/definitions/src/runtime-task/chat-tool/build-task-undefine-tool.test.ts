import { expect, test } from 'bun:test';
import { parseJSONObject } from '@heynixie/log/records';
import { buildMockToolCall, buildMockToolContext } from '@heynixie/tools/test-utils';
import { buildTestDefineInput } from '../../test-utils/build-test-define-input';
import { buildTestTaskYaml } from '../../test-utils/build-test-task-yaml';
import { startTestDefinitions } from '../../test-utils/start-test-definitions';
import { requestDefinitionChange } from '../request-definition-change';
import { buildTaskUndefineTool } from './build-task-undefine-tool';

async function setupTest() {
  const ctx = await startTestDefinitions();

  const tool = buildTaskUndefineTool({
    readDefinitions: () => ctx.context,
    readZone: () => Promise.resolve('UTC'),
  });

  return {
    ...ctx,
    tool,
    undefine: (input: object) => {
      const call = buildMockToolCall({
        tool: 'task.undefine',
        input: parseJSONObject(JSON.stringify(input)),
      });

      return tool.run(call, buildMockToolContext());
    },
  };
}

test('it declares the schedule effect and runs direct', async () => {
  const ctx = await setupTest();

  expect([ctx.tool.declaration.effects, ctx.tool.execution]).toStrictEqual([
    ['schedule'],
    'direct',
  ]);
});

test('it removes a defined definition and returns its ID and the short change ID', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  await requestDefinitionChange(ctx.context, {
    kind: 'define',
    input: buildTestDefineInput({}),
  });

  const outcome = await ctx.undefine({ definitionID: 'water-the-tomatoes' });

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: { definitionID: 'water-the-tomatoes', changeID: expect.any(String) },
  });
});

test("it removes nothing when the calling step's own check refuses", async () => {
  const ctx = await setupTest();

  await ctx.seed();

  await requestDefinitionChange(ctx.context, {
    kind: 'define',
    input: buildTestDefineInput({}),
  });

  const refused = await ctx.tool
    .run(
      buildMockToolCall({
        tool: 'task.undefine',
        input: { definitionID: 'water-the-tomatoes' },
      }),
      buildMockToolContext({
        run: {
          requireUncut: () =>
            Promise.reject(new Error('a forget finished after the step claimed the task')),
        },
      }),
    )
    .catch((error: unknown) => error);

  const outcome = await ctx.undefine({ definitionID: 'water-the-tomatoes' });

  expect({ refused, outcome }).toStrictEqual({
    refused: expect.any(Error),
    outcome: {
      status: 'ok',
      result: { definitionID: 'water-the-tomatoes', changeID: expect.any(String) },
    },
  });
});

test("it runs no seed when the calling step's own check refuses", async () => {
  const ctx = await setupTest();

  await ctx.seed();

  const seeds = { count: 0 };

  const tool = buildTaskUndefineTool({
    readDefinitions: () => ({
      ...ctx.context,
      runSeed: () => {
        seeds.count += 1;

        return ctx.context.runSeed();
      },
    }),
    readZone: () => Promise.resolve('UTC'),
  });

  const refused = await tool
    .run(
      buildMockToolCall({
        tool: 'task.undefine',
        input: { definitionID: 'water-the-tomatoes' },
      }),
      buildMockToolContext({
        run: {
          requireUncut: () =>
            Promise.reject(new Error('a forget finished after the step claimed the task')),
        },
      }),
    )
    .catch((error: unknown) => error);

  expect({ refused, seeds: seeds.count }).toStrictEqual({
    refused: expect.any(Error),
    seeds: 0,
  });
});

test('it returns NOT_FOUND for a definition that does not exist', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  const outcome = await ctx.undefine({ definitionID: 'feed-the-cat' });

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: { refused: { code: 'NOT_FOUND' } },
    refusalCode: 'NOT_FOUND',
  });
});

test('it returns NOT_FOUND for a repo definition that a change already removed', async () => {
  const ctx = await setupTest();

  await ctx.writeRepoTask('water-the-tomatoes', buildTestTaskYaml());
  await ctx.seed();

  await requestDefinitionChange(ctx.context, {
    kind: 'undefine',
    definitionID: 'water-the-tomatoes',
  });

  const outcome = await ctx.undefine({ definitionID: 'water-the-tomatoes' });

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: { refused: { code: 'NOT_FOUND' } },
    refusalCode: 'NOT_FOUND',
  });
});

test('it returns an error for an input that breaks the schema', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  const outcome = await ctx.undefine({});

  expect(outcome.status).toBe('error');
});

test('it returns an error before the definitions are started', async () => {
  const tool = buildTaskUndefineTool({
    readDefinitions: () => null,
    readZone: () => Promise.resolve('UTC'),
  });

  const outcome = await tool.run(
    buildMockToolCall({ tool: 'task.undefine', input: { definitionID: 'water-the-tomatoes' } }),
    buildMockToolContext(),
  );

  expect(outcome.status).toBe('error');
});
