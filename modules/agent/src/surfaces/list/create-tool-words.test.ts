import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { WordingOptions } from '../types.ts';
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
    create: (toolWording: NonNullable<WordingOptions['toolWording']> = {}) =>
      createToolWords(
        {
          findOperation: capability.findListing,
          log: (event, fields) => {
            logged.push([event, fields]);
          },
        },
        { toolWording },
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

  expect(words.word(listing, ctx.capability)).toStrictEqual({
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

  expect(ctx.create().word(listing, ctx.capability)).toStrictEqual(listing);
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
    worded: [words.word(rake, ctx.capability), words.word(rake, ctx.capability)],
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

test('it passes over words for an operation that is not installed, and leaves its name free', async () => {
  const ctx = await setupTest();

  const words = ctx.create({ 'garden.sow': { name: 'garden_dig', description: 'Sows a bed.' } });
  const listing = ctx.readListing('garden.dig');

  expect(words.word(listing, ctx.capability)).toStrictEqual(listing);
});

test('it lets two tools swap their names', async () => {
  const ctx = await setupTest();

  const words = ctx.create({
    'garden.dig': { name: 'garden_rake' },
    'garden.rake': { name: 'garden_dig' },
  });

  expect({
    names: ['garden.dig', 'garden.rake'].map(
      (operation) => words.word(ctx.readListing(operation), ctx.capability)?.toolName,
    ),
    found: ['garden_dig', 'garden_rake'].map(
      (name) => words.findTool(ctx.capability, name)?.operation,
    ),
  }).toStrictEqual({
    names: ['garden_rake', 'garden_dig'],
    found: ['garden.rake', 'garden.dig'],
  });
});

test.each([
  [
    'a name that a model API refuses',
    { 'garden.dig': { name: 'Big Spade' } },
    'the name Big Spade of garden.dig must be lowercase',
  ],
  [
    'one name twice',
    { 'garden.dig': { name: 'spade' }, 'garden.rake': { name: 'spade' } },
    'garden.dig and garden.rake share the name spade',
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

test('it keeps the name it checked when its caller changes the options later', async () => {
  const ctx = await setupTest();

  const tools = { 'garden.dig': { name: 'spade' } };
  const words = ctx.create(tools);

  tools['garden.dig'].name = 'Big Spade';

  expect(words.word(ctx.readListing('garden.dig'), ctx.capability)?.toolName).toBe('spade');
});

test('it adds a sentence about another tool only for a thread that has that tool', async () => {
  const ctx = await setupTest();

  const words = ctx.create({
    'garden.rake': { alongside: { 'garden.dig': 'To turn a bed over, use garden_dig.' } },
  });

  const read = (capability: Pick<typeof ctx.capability, 'findListing'>) =>
    words.findTool(capability, 'garden_rake')?.description;

  expect([read(ctx.capability), read(ctx.withoutDig)]).toStrictEqual([
    'Rakes a bed. To turn a bed over, use garden_dig.',
    'Rakes a bed.',
  ]);
});
