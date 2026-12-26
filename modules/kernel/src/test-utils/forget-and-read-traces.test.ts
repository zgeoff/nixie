import { expect, test } from 'bun:test';
import type { AppendedEvent } from '../authoring/appended-event.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { forgetAndReadTraces } from './forget-and-read-traces.ts';
import { startTestHost } from './start-test-host.ts';

// What an event says and which subjects it says it copied.
type Copied = Pick<Extract<AppendedEvent, { payload: object }>, 'copies' | 'payload'>;

async function setupTest() {
  const kit = defineFeature()({
    name: 'garden',
    subjects: { note: { shortIDPrefix: 'nte', forget: 'plain' } },
    migrations: [],
  });

  const garden = kit.feature({
    operations: {},
    projections: [
      kit.projection({
        name: 'notes',
        version: 1,
        kinds: ['garden.noted', 'garden.copied'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const testHost = await startTestHost({ features: [garden] });

  return {
    // Spread, as a feature's own host helper hands it on.
    testHost: { ...testHost },
    writeGateNote: (text: string) =>
      testHost.write(garden, (tx) =>
        tx.append({
          kind: 'garden.noted',
          subject: { type: 'garden.note', id: 'gate' },
          copies: [],
          payload: { text },
        }),
      ),
    writeCopy: (parts: Omit<AppendedEvent, 'kind' | 'subject' | 'copies' | 'payload'> & Copied) =>
      testHost.write(garden, (tx) =>
        tx.append({
          kind: 'garden.copied',
          subject: { type: 'garden.note', id: 'sign' },
          ...parts,
        }),
      ),
    forgetGateNote: () =>
      testHost.write(garden, (tx) => tx.forget({ type: 'garden.note', id: 'gate' })),
  };
}

test('it finds the words nowhere after the forget when the copy names its source', async () => {
  const ctx = await setupTest();

  await ctx.writeGateNote('The gate code is 4417.');

  await ctx.writeCopy({
    copies: [{ type: 'garden.note', id: 'gate' }],
    payload: { text: 'On the sign: The gate code is 4417.' },
  });

  const traces = await forgetAndReadTraces(ctx.testHost, {
    words: 'gate code is 4417',
    forget: ctx.forgetGateNote,
  });

  expect(traces).toStrictEqual({ before: ['log: garden.noted', 'log: garden.copied'], after: [] });
});

test('it finds the words that a copy naming no source leaves in a sealed payload', async () => {
  const ctx = await setupTest();

  await ctx.writeGateNote('The gate code is 4417.');
  await ctx.writeCopy({ copies: [], payload: { text: 'On the sign: The gate code is 4417.' } });

  const traces = await forgetAndReadTraces(ctx.testHost, {
    words: 'gate code is 4417',
    forget: ctx.forgetGateNote,
  });

  expect(traces).toStrictEqual({
    before: ['log: garden.noted', 'log: garden.copied'],
    after: ['log: garden.copied'],
  });
});

test('it finds the words that a copy leaves unsealed in the log and the store', async () => {
  const ctx = await setupTest();

  await ctx.writeGateNote('The gate code is 4417.');

  await ctx.writeCopy({
    copies: [{ type: 'garden.note', id: 'gate' }],
    clear: { title: 'The gate code is 4417.' },
    payload: {},
  });

  const traces = await forgetAndReadTraces(ctx.testHost, {
    words: 'gate code is 4417',
    forget: ctx.forgetGateNote,
  });

  expect(traces).toStrictEqual({
    before: ['log: garden.noted', 'log: garden.copied', 'store'],
    after: ['log: garden.copied', 'store'],
  });
});

test('it finds the words in the text or the name of a file that stays beside the store', async () => {
  const ctx = await setupTest();

  await ctx.writeGateNote('The gate code is 4417.');

  const files = new Map([
    ['first', 'The gate code is 4417.'],
    ['second', 'The gate code is 4417.'],
    ['third', 'The path is wet.'],
    ['gate code is 4417.txt', 'A sketch.'],
  ]);

  const traces = await forgetAndReadTraces(ctx.testHost, {
    words: 'gate code is 4417',
    forget: async () => {
      await ctx.forgetGateNote();

      files.delete('first');
    },
    readFiles: () => Promise.resolve(files),
  });

  expect(traces).toStrictEqual({
    before: ['log: garden.noted', 'file: first', 'file: second', 'file: gate code is 4417.txt'],
    after: ['file: second', 'file: gate code is 4417.txt'],
  });
});

test('it names each event that holds the words, also two of one kind', async () => {
  const ctx = await setupTest();

  await ctx.writeGateNote('The gate code is 4417.');
  await ctx.writeGateNote('The gate code is 4417 again.');

  const traces = await forgetAndReadTraces(ctx.testHost, {
    words: 'gate code is 4417',
    forget: ctx.forgetGateNote,
  });

  expect(traces).toStrictEqual({ before: ['log: garden.noted', 'log: garden.noted'], after: [] });
});

test('it throws, and forgets nothing, when the words are nowhere before the forget', async () => {
  const ctx = await setupTest();

  await ctx.writeGateNote('The gate code is 4417.');

  let forgets = 0;

  const reading = forgetAndReadTraces(ctx.testHost, {
    words: 'gate code is 9902',
    forget: () => {
      forgets += 1;

      return Promise.resolve();
    },
  });

  await expect(reading).rejects.toThrow('nowhere before the forget');

  expect(forgets).toBe(0);
});

test.each([
  { fault: 'too short', words: 'gate' },
  { fault: 'with a quote mark', words: 'the "gate" code' },
  { fault: 'with a backslash', words: String.raw`the \gate code` },
  { fault: 'with a line break', words: 'the gate\ncode' },
  { fault: 'with a letter outside ASCII', words: 'the café code' },
])('it refuses words $fault', async (row) => {
  const ctx = await setupTest();

  const reading = forgetAndReadTraces(ctx.testHost, {
    words: row.words,
    forget: ctx.forgetGateNote,
  });

  await expect(reading).rejects.toThrow('plain characters');
});
