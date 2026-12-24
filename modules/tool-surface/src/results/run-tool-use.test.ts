import { expect, test } from 'bun:test';
import { buildToolStep, createSurfaceHost } from '@heynixie/agent/test-utils';
import { defineFeature, done, field, invalid } from '@heynixie/kernel';
import type { InvalidInput } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { z } from 'zod';
import { createWordingFaults } from '../create-wording-faults.ts';
import { createToolWords } from '../list/create-tool-words.ts';
import type { SurfaceParts } from '../types.ts';
import { runToolUse } from './run-tool-use.ts';

function setupTest() {
  return {
    // Starts a host whose one operation takes an object of the fields and runs the check, then
    // sends it the input as the model would, and returns the text the model reads.
    readUseText: async (
      fields: z.core.$ZodShape,
      sent: unknown,
      check?: (value: unknown) => InvalidInput | undefined,
    ) => {
      const kit = defineFeature<object>()({
        name: 'garden',
        subjects: { plant: { shortIDPrefix: 'plt' } },
        migrations: [],
      });

      const logJob = kit.operation({
        description: 'Logs a garden job.',
        input: z.strictObject(fields),
        output: z.null(),
        ...(check === undefined ? {} : { check }),
        impact: () => ({
          changesData: true,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Log a garden job.', fields: [] }),
        apply: () => done(null),
      });

      const garden = kit.feature({ operations: { 'garden.log': logJob } });

      const testHost = await startTestHost({ features: [garden] });

      const parts: SurfaceParts = {
        host: createSurfaceHost({ host: testHost.host, zone: 'Australia/Sydney' }),
        faults: createWordingFaults(() => {}),
        tools: createToolWords({ findOperation: () => null }, { log: () => {} }),
        options: {
          startsLoaded: 'all',
          threadNames: () => Promise.reject(new Error('a tool use names no thread')),
          ownerName: 'your human',
          log: () => {},
        },
      };

      const step = buildToolStep({
        threadID: 'thread-1',
        capability: testHost.capability(['garden.log']),
      });

      const outcome = await runToolUse(parts, step, {
        threadID: 'thread-1',
        toolUseID: 'use-1',
        name: 'garden_log',
        input: sent,
        seen: [],
        seenItems: [],
        loaded: null,
        signal: new AbortController().signal,
      });

      return outcome.text;
    },
  };
}

test.each([
  {
    name: 'a declared field and its rule',
    fields: { confidence: z.enum(['low', 'high']) },
    sent: { confidence: 'middling' },
    text: 'data/confidence must be equal to one of the allowed values',
  },
  {
    name: 'a required field that the input leaves out',
    fields: { confidence: z.enum(['low', 'high']), note: z.string() },
    sent: { note: 'x' },
    text: "data must have required property 'confidence'",
  },
  {
    name: 'a string over its limit',
    fields: { text: z.string().max(2000) },
    sent: { text: 'x'.repeat(2347) },
    text: 'data/text is 2,347 characters, 347 over the 2,000 limit',
  },
  {
    name: 'an array over its limit',
    fields: { text: z.array(z.number()).max(3) },
    sent: { text: [1, 2, 3, 4, 5] },
    text: 'data/text is 5 items, 2 over the 3 limit',
  },
  {
    name: 'a string under its limit',
    fields: { text: z.string().min(3) },
    sent: { text: 'ab' },
    text: 'data/text must NOT have fewer than 3 characters',
  },
  {
    name: 'a string over its limit, counting a character outside the basic plane once',
    fields: { text: z.string().max(2) },
    sent: { text: '😀😀😀' },
    text: 'data/text is 3 characters, 1 over the 2 limit',
  },
  {
    name: 'both types of a nullable field',
    fields: { next: z.string().nullable() },
    sent: { next: 7 },
    text: 'data/next must be string,null',
  },
  {
    name: 'a key that the schema does not declare',
    fields: { name: z.string() },
    sent: { name: 'x', extra: 1 },
    text: 'data must NOT have additional properties',
  },
  {
    name: 'an invalid key of a map',
    fields: { fields: z.record(z.string().max(3), z.number()) },
    sent: { fields: { abcd: 1 } },
    text: 'data/fields has a key name that is invalid',
  },
  {
    name: 'a number under its minimum',
    fields: { page: z.int().min(1) },
    sent: { page: 0 },
    text: 'data/page must be >= 1',
  },
  {
    name: 'a string that misses its pattern',
    fields: { id: z.string().regex(/^k[0-9]+$/u) },
    sent: { id: 'x' },
    text: 'data/id must match pattern "^k[0-9]+$"',
  },
  {
    name: 'a nullable string that misses its pattern',
    fields: { id: z.string().regex(/^k/u).nullable() },
    sent: { id: 'x' },
    text: 'data/id must match pattern "^k"',
  },
  {
    name: 'a nullable constant',
    fields: { kind: z.literal('a').nullable() },
    sent: { kind: 'b' },
    text: 'data/kind must be equal to constant',
  },
  {
    name: 'a value under a key the schema does not declare',
    fields: { fields: z.record(z.string(), z.number()) },
    sent: { fields: { anything: 'x' } },
    text: 'data/fields/* must be number',
  },
  {
    name: 'the type and the allowed values of a value of the wrong type',
    fields: { confidence: z.enum(['low', 'high']) },
    sent: { confidence: 1 },
    text: 'data/confidence must be string, data/confidence must be equal to one of the allowed values',
  },
  {
    name: 'every field that fails, not only the first',
    fields: { tide: z.string(), berth: z.number() },
    sent: { tide: 1, berth: 'x' },
    text: 'data/tide must be string, data/berth must be number',
  },
  {
    name: 'a time field as the text it takes',
    fields: { dueAtMs: field.time() },
    sent: { dueAtMs: true },
    text: 'data/dueAtMs must be string',
  },
  {
    name: 'a subject field that holds no short ID',
    fields: { source: field.subject() },
    sent: { source: 'plt_zzzz' },
    text: 'data/source is no short ID nixie knows',
  },
])('it words $name as v1 did', async (row) => {
  const ctx = setupTest();

  const text = await ctx.readUseText(row.fields, row.sent);

  expect(text).toBe(row.text);
});

test.each([
  ['a oneOf', 'xor', 'must match exactly one schema in oneOf'],
  ['an anyOf', 'union', 'must match a schema in anyOf'],
] as const)(
  'it words the pattern and the constant of a field inside a branch of %s, then the rule',
  async (_name, combine, rule) => {
    const ctx = setupTest();
    const id = z.string().regex(/^k/u);
    const branch = z.strictObject({ id, kind: z.literal('a') });
    const pick = combine === 'xor' ? z.xor([branch, z.string()]) : z.union([branch, z.string()]);

    const text = await ctx.readUseText({ pick }, { pick: { id: 'x', kind: 'b' } });

    expect(text).toBe(
      'data/pick/id must match pattern "^k", data/pick/kind must be equal to constant, ' +
        `data/pick must be string, data/pick ${rule}`,
    );
  },
);

test('it words the pattern of a field inside the one branch of an anyOf that an item could match', async () => {
  const ctx = setupTest();
  const item = z.strictObject({ id: z.string().regex(/^k/u) });
  const items = z.array(z.union([item, z.number()]));

  const text = await ctx.readUseText({ items }, { items: [1, { id: 'x' }] });

  expect(text).toBe('data/items/1/id must match pattern "^k"');
});

test('it words the pattern of the branch whose tag the value carries', async () => {
  const ctx = setupTest();
  const first = z.strictObject({ kind: z.literal('a'), id: z.string().regex(/^a/u) });
  const second = z.strictObject({ kind: z.literal('b'), id: z.string().regex(/^b/u) });
  const pick = z.union([first, second]);

  const text = await ctx.readUseText({ pick }, { pick: { kind: 'b', id: 'x' } });

  expect(text).toBe('data/pick/id must match pattern "^b"');
});

test('it words the constant of a field inside a nullable object', async () => {
  const ctx = setupTest();
  const pick = z.strictObject({ kind: z.literal('a') }).nullable();

  const text = await ctx.readUseText({ pick }, { pick: { kind: 'b' } });

  expect(text).toBe('data/pick/kind must be equal to constant');
});

test("it words an issue from the operation's own check with its field and its message", async () => {
  const ctx = setupTest();

  const text = await ctx.readUseText({ litres: z.number() }, { litres: 13 }, () =>
    invalid('litres', 'pick another amount'),
  );

  expect(text).toBe('data/litres pick another amount');
});

test('it repeats neither a value nor a key that the call sent', async () => {
  const ctx = setupTest();
  const marker = 'MARKER-7f3a';

  const fields = {
    pagesRead: z.array(z.string().regex(/^p/u)),
    tags: z.record(z.string().max(3), z.number()),
    label: z.string().refine((value) => value === 'kale', { error: 'must be kale' }),
  };

  const sent = {
    pagesRead: [marker],
    [marker]: marker,
    tags: { [marker]: marker },
    label: marker,
  };

  const labelOnly = { label: z.string() };

  const texts = await Promise.all([
    ctx.readUseText(fields, sent),
    ctx.readUseText(labelOnly, { label: marker }, () => invalid('label', `"${marker}" is taken`)),
  ]);

  expect(texts.join('\n')).not.toContain(marker);
});
