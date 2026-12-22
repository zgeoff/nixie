import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import type { ActionResult } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { z } from 'zod';
import { CUT_ACTION_TEXT, LOST_RESULT_TEXTS } from './constants.ts';

async function setupTest() {
  const hooks: { digging: () => Promise<void> } = { digging: () => Promise.resolve() };

  const build = () => {
    const kit = defineFeature<object>()({
      name: 'shed',
      subjects: { note: { shortIDPrefix: 'shn' } },
      migrations: [],
    });

    const dig = kit.operation({
      description: 'Digs a bed.',
      input: z.object({}),
      output: z.string(),
      impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
      describe: () => ({ sentence: 'Dig a bed', fields: [] }),
      prepare: () => hooks.digging(),
      apply: () => done('dug'),
    });

    const read = kit.operation({
      description: 'Reads a note.',
      input: z.object({ eventID: z.string() }),
      output: z.string(),
      impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
      describe: () => ({ sentence: 'Read a note', fields: [] }),
      apply: async (tx, input) => {
        const opened = await tx.readPayload(input.eventID);

        return done(opened.kind);
      },
    });

    // The log takes an event only once a projection lists its kind.
    const notes = kit.projection({
      name: 'notes',
      version: '1',
      kinds: ['shed.noted'],
      reset: () => Promise.resolve(),
      apply: () => Promise.resolve(),
      forget: () => Promise.resolve(),
    });

    return kit.feature({
      operations: { 'shed.dig': dig, 'shed.read': read },
      projections: [notes],
    });
  };

  const shed = build();

  const testHost = await startTestHost({ features: [shed], resultsKeptMs: 1000 });

  return {
    ...testHost,
    hooks,
    you: testHost.capability(),
    crash: () => testHost.crash([build()]),
    writeNote: () =>
      testHost.write(shed, (tx) =>
        tx.append({
          kind: 'shed.noted',
          subject: tx.newSubject('shed.note'),
          payload: { text: 'oil the hinges' },
        }),
      ),
    forgetNote: (id: string) => testHost.write(shed, (tx) => tx.forget({ type: 'shed.note', id })),
    readReason: (result: ActionResult) => (result.kind === 'failed' ? result.reason : result.kind),
  };
}

test('it holds what the kernel says of an action that a crash cut', async () => {
  const ctx = await setupTest();

  const reached = Promise.withResolvers<void>();

  ctx.hooks.digging = () => {
    reached.resolve();

    return new Promise(() => {});
  };

  void ctx.you.act('shed.dig', {}, { once: 'bed/call-1' });

  await reached.promise;

  const next = await ctx.crash();
  const repeat = await next.capability().act('shed.dig', {}, { once: 'bed/call-1' });

  expect(ctx.readReason(repeat)).toBe(CUT_ACTION_TEXT);
});

test('it holds what the kernel says of a result that was forgotten', async () => {
  const ctx = await setupTest();
  const note = await ctx.writeNote();

  await ctx.you.act('shed.read', { eventID: note.eventID }, { once: 'bed/call-1' });
  await ctx.forgetNote(note.subject.id);

  const repeat = await ctx.you.act('shed.read', { eventID: note.eventID }, { once: 'bed/call-1' });

  expect(ctx.readReason(repeat)).toBeOneOf([...LOST_RESULT_TEXTS]);
});

test('it holds what the kernel says of a result that expired', async () => {
  const ctx = await setupTest();

  await ctx.you.act('shed.dig', {}, { once: 'bed/call-1' });

  ctx.clock.advance(1000);

  await ctx.runWorker('kernel.result-expiry');

  const repeat = await ctx.you.act('shed.dig', {}, { once: 'bed/call-1' });

  expect(ctx.readReason(repeat)).toBeOneOf([...LOST_RESULT_TEXTS]);
});

test('it holds what the kernel says of a result that it never kept', async () => {
  const ctx = await setupTest();

  await ctx.you.act('kernel.questions', { state: 'open' }, { once: 'bed/call-1' });

  const repeat = await ctx.you.act('kernel.questions', { state: 'open' }, { once: 'bed/call-1' });

  expect(ctx.readReason(repeat)).toBeOneOf([...LOST_RESULT_TEXTS]);
});
