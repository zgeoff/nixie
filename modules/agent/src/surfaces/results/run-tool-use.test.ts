import { expect, test } from 'bun:test';
import { defineFeature, done, field, invalid } from '@heynixie/kernel';
import type { InvalidInput } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { z } from 'zod';
import { buildToolStep, createSurfaceHost } from '../../loop/test-utils/index.ts';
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
        subjects: { plant: { shortIDPrefix: 'plt', forget: 'plain' } },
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
        tools: createToolWords({ findOperation: () => null, log: () => {} }, {}),
        options: {
          readThreadNames: () => Promise.reject(new Error('a tool use names no thread')),
          ownerName: 'your human',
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
    text: 'confidence must be one of low, high.',
  },
  {
    name: 'a required field that the input leaves out',
    fields: { confidence: z.enum(['low', 'high']), note: z.string() },
    sent: { note: 'x' },
    text: 'confidence is missing.',
  },
  {
    name: 'a string over its limit',
    fields: { text: z.string().max(2000) },
    sent: { text: 'x'.repeat(2347) },
    text: 'text is 2,347 characters, 347 over the limit of 2,000.',
  },
  {
    name: 'an array over its limit',
    fields: { text: z.array(z.number()).max(3) },
    sent: { text: [1, 2, 3, 4, 5] },
    text: 'text is 5 items, 2 over the limit of 3.',
  },
  {
    name: 'a string under its limit',
    fields: { text: z.string().min(3) },
    sent: { text: 'ab' },
    text: 'text must be at least 3 characters.',
  },
  {
    name: 'a string over its limit, counting a character outside the basic plane once',
    fields: { text: z.string().max(2) },
    sent: { text: '😀😀😀' },
    text: 'text is 3 characters, 1 over the limit of 2.',
  },
  {
    name: 'both types of a nullable field',
    fields: { next: z.string().nullable() },
    sent: { next: 7 },
    text: 'next must be text or null.',
  },
  {
    name: 'a key that the schema does not declare',
    fields: { name: z.string() },
    sent: { name: 'x', extra: 1 },
    text: 'This tool takes only name.',
  },
  {
    name: 'an invalid key of a map',
    fields: { fields: z.record(z.string().max(3), z.number()) },
    sent: { fields: { abcd: 1 } },
    text: "A name inside fields isn't allowed.",
  },
  {
    name: 'a number under its minimum',
    fields: { page: z.int().min(1) },
    sent: { page: 0 },
    text: 'page must be 1 or more.',
  },
  {
    name: 'a string that misses its pattern',
    fields: { id: z.string().regex(/^k[0-9]+$/u) },
    sent: { id: 'x' },
    text: 'id has the wrong form.',
  },
  {
    name: 'a nullable string that misses its pattern',
    fields: { id: z.string().regex(/^k/u).nullable() },
    sent: { id: 'x' },
    text: 'id has the wrong form.',
  },
  {
    name: 'a nullable constant',
    fields: { kind: z.literal('a').nullable() },
    sent: { kind: 'b' },
    text: 'kind must be a.',
  },
  {
    name: 'a value under a key the schema does not declare',
    fields: { fields: z.record(z.string(), z.number()) },
    sent: { fields: { anything: 'x' } },
    text: 'fields.* must be a number.',
  },
  {
    name: 'the allowed values for a value of the wrong type',
    fields: { confidence: z.enum(['low', 'high']) },
    sent: { confidence: 1 },
    text: 'confidence must be one of low, high.',
  },
  {
    name: 'every field that fails, not only the first',
    fields: { tide: z.string(), berth: z.number() },
    sent: { tide: 1, berth: 'x' },
    text: 'tide must be text.\n- berth must be a number.',
  },
  {
    name: 'a time field as the text it takes',
    fields: { dueAtMs: field.time() },
    sent: { dueAt: true },
    text: 'dueAt must be text.',
  },
  {
    name: 'a subject field that holds no short ID',
    fields: { source: field.subject() },
    sent: { source: 'plt_zzzz' },
    text: 'source is no ID nixie knows. Copy it from the result or message that showed it.',
  },
  {
    name: 'a field with a sentence of its own, in place of the general one',
    fields: { bed: z.string({ error: 'set bed to the name of a bed, such as north' }) },
    sent: { bed: 4 },
    text: 'Set bed to the name of a bed, such as north.',
  },
  {
    name: 'a sentence of its own for one of the rules of a field',
    fields: { bed: z.string().max(3, 'a bed has a short name') },
    sent: { bed: 'north' },
    text: 'bed: a bed has a short name.',
  },
  {
    name: 'the types of a union when the value has none of them',
    fields: { depth: z.union([z.string(), z.number()]) },
    sent: { depth: true },
    text: 'depth must be text or a number.',
  },
])('it words $name', async (row) => {
  const ctx = setupTest();

  const text = await ctx.readUseText(row.fields, row.sent);

  expect(text).toBe(`This call did not run, because its input doesn't fit:\n- ${row.text}`);
});

test.each([
  ['a oneOf', 'xor'],
  ['an anyOf', 'union'],
] as const)(
  'it words what is wrong with the branch of %s that fits best',
  async (_name, combine) => {
    const ctx = setupTest();
    const id = z.string().regex(/^k/u);
    const branch = z.strictObject({ id, kind: z.literal('a') });
    const pick = combine === 'xor' ? z.xor([branch, z.string()]) : z.union([branch, z.string()]);

    const text = await ctx.readUseText({ pick }, { pick: { id: 'x', kind: 'b' } });

    expect(text).toBe(
      "This call did not run, because its input doesn't fit:\n- pick.id has the wrong form.\n- pick.kind must be a.",
    );
  },
);

test('it words the pattern of a field inside the one branch of an anyOf that an item could match', async () => {
  const ctx = setupTest();
  const item = z.strictObject({ id: z.string().regex(/^k/u) });
  const items = z.array(z.union([item, z.number()]));

  const text = await ctx.readUseText({ items }, { items: [1, { id: 'x' }] });

  expect(text).toBe(
    "This call did not run, because its input doesn't fit:\n- items[1].id has the wrong form.",
  );
});

test('it words the pattern of the branch whose tag the value carries', async () => {
  const ctx = setupTest();
  const first = z.strictObject({ kind: z.literal('a'), id: z.string().regex(/^a/u) });
  const second = z.strictObject({ kind: z.literal('b'), id: z.string().regex(/^b/u) });
  const pick = z.union([first, second]);

  const text = await ctx.readUseText({ pick }, { pick: { kind: 'b', id: 'x' } });

  expect(text).toBe(
    "This call did not run, because its input doesn't fit:\n- pick.id has the wrong form.",
  );
});

test('it words the tags that a tagged union takes when no branch has the one sent', async () => {
  const ctx = setupTest();
  const dig = z.strictObject({ kind: z.literal('dig') });
  const prune = z.strictObject({ kind: z.literal('prune') });
  const job = z.discriminatedUnion('kind', [dig, prune]);

  const text = await ctx.readUseText({ job }, { job: { kind: 'paint' } });

  expect(text).toBe(
    "This call did not run, because its input doesn't fit:\n- job.kind must be one of dig, prune.",
  );
});

test('it words the constant of a field inside a nullable object', async () => {
  const ctx = setupTest();
  const pick = z.strictObject({ kind: z.literal('a') }).nullable();

  const text = await ctx.readUseText({ pick }, { pick: { kind: 'b' } });

  expect(text).toBe(
    "This call did not run, because its input doesn't fit:\n- pick.kind must be a.",
  );
});

test("it words an issue from the operation's own check with its field and its message", async () => {
  const ctx = setupTest();

  const text = await ctx.readUseText({ litres: z.number() }, { litres: 13 }, () =>
    invalid('litres', 'pick another amount'),
  );

  expect(text).toBe(
    "This call did not run, because its input doesn't fit:\n- litres: pick another amount.",
  );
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
