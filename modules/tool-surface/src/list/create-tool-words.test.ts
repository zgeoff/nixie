import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { ToolSurfaceOptions } from '../types.ts';
import { createToolWords } from './create-tool-words.ts';

async function setupTest() {
  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: {},
    migrations: [],
  });

  const plain = {
    input: z.strictObject({ bed: z.string().describe('The bed.'), depth: z.number() }),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Garden work.', fields: [] }),
    apply: () => done(null),
  };

  const dig = kit.operation({ ...plain, description: 'Digs a bed.' });
  const rake = kit.operation({ ...plain, description: 'Rakes a bed.' });
  const garden = kit.feature({ operations: { 'garden.dig': dig, 'garden.rake': rake } });

  const testHost = await startTestHost({ features: [garden] });

  const capability = testHost.capability();
  const logged: unknown[] = [];

  return {
    logged,
    capability,
    withoutDig: testHost.capability(['garden.rake']),
    readListing: (operation: string) => {
      const listing = capability.findListing(operation);

      invariant(listing !== null, `the host has ${operation}`);

      return listing;
    },
    create: (tools?: ToolSurfaceOptions['tools']) =>
      createToolWords(
        { findOperation: capability.findListing },
        {
          log: (event, fields) => {
            logged.push([event, fields]);
          },
          ...(tools === undefined ? {} : { tools }),
        },
      ),
  };
}

test('it gives a tool the name, the description and the field words it is given, and keeps the rest', async () => {
  const ctx = await setupTest();

  const listing = ctx.readListing('garden.dig');

  const words = ctx.create({
    'garden.dig': {
      name: 'spade',
      description: 'Turns a bed over.',
      fields: { bed: 'Which bed.' },
    },
  });

  expect(words.word(listing)).toStrictEqual({
    ...listing,
    toolName: 'spade',
    description: 'Turns a bed over.',
    input: {
      ...listing.input,
      properties: {
        bed: { type: 'string', description: 'Which bed.' },
        depth: { type: 'number' },
      },
    },
  });
});

test('it leaves a tool as its operation words it when it is given no words', async () => {
  const ctx = await setupTest();

  const listing = ctx.readListing('garden.rake');

  expect(ctx.create().word(listing)).toBe(listing);
});

test.each([
  ['spade', 'garden.dig'],
  ['garden.dig', 'garden.dig'],
  ['garden_dig', undefined],
  ['garden_rake', 'garden.rake'],
  ['garden_sow', undefined],
])('it finds behind the name %s the operation %p', async (name, operation) => {
  const ctx = await setupTest();

  const words = ctx.create({ 'garden.dig': { name: 'spade' } });

  expect(words.findTool(ctx.capability, name)?.operation).toBe(operation);
});

test('it leaves out a tool whose name another operation was given, and reports it once', async () => {
  const ctx = await setupTest();

  const words = ctx.create({ 'garden.dig': { name: 'garden_rake' } });
  const rake = ctx.readListing('garden.rake');

  expect({
    worded: [words.word(rake), words.word(rake)],
    found: words.findTool(ctx.capability, 'garden_rake')?.operation,
    foundWithoutDig: words.findTool(ctx.withoutDig, 'garden_rake'),
    logged: ctx.logged,
  }).toStrictEqual({
    worded: [null, null],
    found: 'garden.dig',
    foundWithoutDig: null,
    logged: [['tools.name_taken', { operation: 'garden.rake', holder: 'garden.dig' }]],
  });
});

test.each([
  ['an operation that is not installed', { 'garden.sow': {} }, 'garden.sow is not installed'],
  [
    'a name that a model API refuses',
    { 'garden.dig': { name: 'Big Spade' } },
    'the name Big Spade of garden.dig must be lowercase',
  ],
  [
    'one name twice',
    { 'garden.dig': { name: 'spade' }, 'garden.rake': { name: 'spade' } },
    'garden.rake takes the name spade, which another tool has',
  ],
  [
    'a field that the operation lacks',
    { 'garden.dig': { fields: { width: 'How wide.' } } },
    'garden.dig has no field width',
  ],
])('it refuses %s', async (_title, tools, issue) => {
  const ctx = await setupTest();

  expect(() => ctx.create(tools)).toThrow(issue);
});
