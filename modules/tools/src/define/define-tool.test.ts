import { expect, test } from 'bun:test';
import type { JSONObject } from '@heynixie/log/records';
import { z } from 'zod';
import { buildToolRegistry } from '../build-tool-registry';
import { buildMockToolCall } from '../test-utils/build-mock-tool-call';
import { buildMockToolContext } from '../test-utils/build-mock-tool-context';
import { defineResolvedTool } from './define-resolved-tool';
import { defineTool } from './define-tool';

function setupTest() {
  const seen: unknown[] = [];
  const output = z.strictObject({ text: z.string() });
  const resolvedIDs = z.record(z.string(), z.array(z.string()));

  const declaration = {
    effects: ['read'],
    destinations: [],
    amount: null,
    content: [],
    results: { text: 'owner_data' },
  } as const;

  const notesInput = z.strictObject({ query: z.string(), limit: z.int().default(5) });
  const connections = z.union([z.array(z.string()), resolvedIDs]);
  const jobInput = z.strictObject({ connections: z.array(z.string()) });
  const jobRunInput = z.strictObject({ connections });

  const tool = defineTool({
    name: 'notes.read',
    description: 'Reads a note.',
    execution: 'direct',
    input: notesInput,
    output,
    declaration,
    run: (call) => {
      seen.push(call.input);

      return Promise.resolve({ status: 'ok', result: { text: call.input.query } });
    },
  });

  const resolvedTool = defineResolvedTool({
    name: 'jobs.define',
    description: 'Defines a job.',
    execution: 'direct',
    input: jobInput,
    runInput: jobRunInput,
    output,
    declaration,
    run: (call) => {
      seen.push(call.input);

      return Promise.resolve({ status: 'ok', result: { text: 'done' } });
    },
  });

  const checked: unknown[] = [];

  const countedInput = z.strictObject({
    query: z.string().superRefine((query) => {
      checked.push(query);
    }),
  });

  const countedTool = defineTool({
    name: 'notes.count',
    description: 'Counts a note.',
    execution: 'direct',
    input: countedInput,
    output,
    declaration,
    run: (call) => Promise.resolve({ status: 'ok', result: { text: call.input.query } }),
  });

  const registered = buildToolRegistry([countedTool], null).findTool('notes.count');

  return {
    tool,
    resolvedTool,
    seen,
    checked,
    countedTool,
    checkCountedInput: (input: JSONObject) => registered?.parseInput(input),
    context: buildMockToolContext(),
  };
}

test('it runs the tool with the input that its schema parsed, defaults filled', async () => {
  const ctx = setupTest();

  await ctx.tool.run(buildMockToolCall({ input: { query: 'milk' } }), ctx.context);

  expect(ctx.seen).toStrictEqual([{ query: 'milk', limit: 5 }]);
});

test('it answers an input that the schema refuses with an error outcome, and runs nothing', async () => {
  const ctx = setupTest();

  const outcome = await ctx.tool.run(buildMockToolCall({ input: {} }), ctx.context);

  expect(outcome).toStrictEqual({
    status: 'error',
    message: "data must have required property 'query'",
  });

  expect(ctx.seen).toStrictEqual([]);
});

test('it runs a resolved tool with the input that its run input schema parsed', async () => {
  const ctx = setupTest();
  const input = { connections: { 'web.fetch': ['a1'] } };

  await ctx.resolvedTool.run(buildMockToolCall({ input }), ctx.context);

  expect(ctx.seen).toStrictEqual([{ connections: { 'web.fetch': ['a1'] } }]);
});

test('it runs the refinements of its input schema once for an input that the registry checked', async () => {
  const ctx = setupTest();
  const input = { query: 'milk' };

  ctx.checkCountedInput(input);

  await ctx.countedTool.run(buildMockToolCall({ input }), ctx.context);

  expect(ctx.checked).toStrictEqual(['milk']);
});

test('it parses again an input object that a run already took', async () => {
  const ctx = setupTest();
  const input = { query: 'milk' };

  ctx.checkCountedInput(input);

  await ctx.countedTool.run(buildMockToolCall({ input }), ctx.context);

  input.query = 'eggs';

  await ctx.countedTool.run(buildMockToolCall({ input }), ctx.context);

  expect(ctx.checked).toStrictEqual(['milk', 'eggs']);
});

test('it parses again an input object that the registry did not check', async () => {
  const ctx = setupTest();

  ctx.checkCountedInput({ query: 'milk' });

  await ctx.countedTool.run(buildMockToolCall({ input: { query: 'eggs' } }), ctx.context);

  expect(ctx.checked).toStrictEqual(['milk', 'eggs']);
});
