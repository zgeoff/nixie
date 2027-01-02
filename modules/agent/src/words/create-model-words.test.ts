import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { buildFakeFiles } from '../loop/test-utils/build-fake-files.ts';
import { bindShortIDs } from './bind-short-ids.ts';
import { createModelWords } from './create-model-words.ts';

function setupTest() {
  const zone = 'Australia/Sydney';

  const words = createModelWords({
    readZone: () => Promise.resolve(zone),
    files: buildFakeFiles(),
  });

  words[bindShortIDs]({
    readShortID: () => Promise.resolve(null),
    resolve: () => Promise.resolve(null),
  });

  return {
    words,
    zone,
    schemaOf: (type: z.ZodType) => z.toJSONSchema(type),
  };
}

test('it leaves the unit out of the name of each field that takes a time', () => {
  const ctx = setupTest();

  const type = z.strictObject({
    dueAtMs: field.time(),
    endsAtMs: field.time().nullable().exactOptional(),
    nextAtMs: z.array(field.time()),
    waitMs: z.int(),
  });

  const schema = ctx.schemaOf(type);
  const shown = ctx.words.buildSchema(schema);

  expect(shown).toMatchObject({
    properties: {
      dueAt: { type: 'string' },
      endsAt: { anyOf: [{ type: 'string' }, { type: 'null' }] },
      nextAt: { type: 'array', items: { type: 'string' } },
      waitMs: { type: 'integer' },
    },
    required: ['dueAt', 'nextAt', 'waitMs'],
  });
});

test('it keeps the unit where another field has the shorter name', () => {
  const ctx = setupTest();
  const schema = ctx.schemaOf(z.strictObject({ due: z.string(), dueMs: field.time() }));
  const shown = ctx.words.buildSchema(schema);

  expect(shown).toMatchObject({
    properties: { due: { type: 'string' }, dueMs: { type: 'string' } },
  });
});

test.each([
  [
    'a field at the top',
    () => z.strictObject({ dueAtMs: field.time() }),
    { dueAt: '2027-01-01T09:00Z' },
    { dueAtMs: Date.UTC(2027, 0, 1, 9) },
  ],
  [
    'a field inside another',
    () => {
      const after = z.strictObject({ editedAtMs: field.time() });

      return z.strictObject({ after });
    },
    { after: { editedAt: '2027-01-01T09:00Z' } },
    { after: { editedAtMs: Date.UTC(2027, 0, 1, 9) } },
  ],
  [
    'a list of times',
    () => z.strictObject({ nextAtMs: z.array(field.time()) }),
    { nextAt: ['2027-01-01T09:00Z'] },
    { nextAtMs: [Date.UTC(2027, 0, 1, 9)] },
  ],
  [
    'one branch of a union, in a list',
    () => {
      const once = z.strictObject({ kind: z.literal('once'), dueAtMs: field.time() });
      const never = z.strictObject({ kind: z.literal('never') });
      const either = z.discriminatedUnion('kind', [once, never]);

      return z.array(either);
    },
    [{ kind: 'once', dueAt: '2027-01-01T09:00Z' }, { kind: 'never' }],
    [{ kind: 'once', dueAtMs: Date.UTC(2027, 0, 1, 9) }, { kind: 'never' }],
  ],
  [
    'a field that names its schema',
    () => {
      const dueAtMs = field.time().meta({ id: 'dueTime' });

      return z.strictObject({ dueAtMs });
    },
    { dueAt: '2027-01-01T09:00Z' },
    { dueAtMs: Date.UTC(2027, 0, 1, 9) },
  ],
  [
    'the own name of the field',
    () => z.strictObject({ dueAtMs: field.time() }),
    { dueAtMs: '2027-01-01T09:00Z' },
    { dueAtMs: Date.UTC(2027, 0, 1, 9) },
  ],
])('it reads a time a model wrote for %s', async (_name, buildType, written, value) => {
  const ctx = setupTest();
  const schema = ctx.schemaOf(buildType());

  const read = await ctx.words.resolveInput(schema, written, { zone: ctx.zone });

  expect(read).toStrictEqual({ kind: 'translated', value });
});

test('it leaves both keys when a model writes one time under two names', async () => {
  const ctx = setupTest();
  const schema = ctx.schemaOf(z.strictObject({ dueAtMs: field.time() }));
  const written = { dueAt: '2027-01-01T09:00Z', dueAtMs: '2027-01-02T09:00Z' };

  const read = await ctx.words.resolveInput(schema, written, { zone: ctx.zone });

  expect(read).toStrictEqual({
    kind: 'translated',
    value: { dueAt: '2027-01-01T09:00Z', dueAtMs: Date.UTC(2027, 0, 2, 9) },
  });
});

test('it shows each time under a name with no unit, one with no value too', async () => {
  const ctx = setupTest();

  const wait = z.strictObject({
    setAtMs: field.time(),
    lastWakeAtMs: field.time().nullable(),
    note: field.outsideText(),
    windowMs: z.int(),
  });

  const type = z.strictObject({ waits: z.array(wait) });

  const output = {
    waits: [{ setAtMs: 0, lastWakeAtMs: null, note: 'a gate', windowMs: 500 }],
  };

  const shown = await ctx.words.resolveOutput(ctx.schemaOf(type), output, {
    threadID: null,
    zone: 'UTC',
    times: 'exact',
  });

  expect(shown).toStrictEqual({
    value: {
      waits: [
        {
          setAt: expect.toStartWith('1970-01-01T00:00'),
          lastWakeAt: null,
          note: 'a gate',
          windowMs: 500,
        },
      ],
    },
    files: [],
    outside: [{ path: ['waits', 0, 'note'], value: 'a gate' }],
    modelTexts: [],
  });
});

test('it names each field in an issue as a model reads it', () => {
  const ctx = setupTest();
  const after = z.strictObject({ editedAtMs: field.time() });
  const schema = ctx.schemaOf(z.strictObject({ after, dueAtMs: field.time() }));

  const issues = ctx.words.buildIssues(schema, [
    { path: ['after', 'editedAtMs'], message: 'is no time' },
    { path: [], message: 'remove colour; set takes only dueAtMs' },
  ]);

  expect(issues).toStrictEqual([
    { path: ['after', 'editedAt'], message: 'is no time' },
    { path: [], message: 'remove colour; set takes only dueAt' },
  ]);
});
