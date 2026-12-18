import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import type { SubjectRef } from '../core-tier/types.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { ActionID } from '../types.ts';

async function setupTest() {
  const kit = defineFeature<Record<string, never>>()({
    name: 'shelf',
    subjects: { note: {} },
    migrations: [],
  });

  const count = kit.operation({
    description: 'Counts the books.',
    input: z.object({}),
    output: z.object({ books: z.number() }),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Count the books.', fields: [] }),
    apply: () => done({ books: 3 }),
  });

  const shelf = kit.feature({
    operations: { 'shelf.count': count },
    projections: [
      kit.projection({
        name: 'notes',
        version: '1',
        kinds: ['shelf.noted'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
  });

  const testHost = await startTestHost({
    features: [shelf],
    workers: 'running',
    resultsKeptMs: 30 * 86_400_000,
  });

  const owner = testHost.host.capability({ id: 'owner', label: 'you' }, [
    'shelf.count',
    'kernel.result',
    'kernel.activity',
  ]);

  return {
    count: async () => {
      const counted = await owner.act('shelf.count', {});

      invariant(counted.kind === 'done', 'a count is done');

      return counted.actionID;
    },
    readResult: async (actionID: ActionID) => {
      const read = await owner.act('kernel.result', { actionID });

      invariant(read.kind === 'done', 'a result reads');

      return read.value.result;
    },
    note: (role: 'quotes' | 'copies', target: SubjectRef) =>
      testHost.write(shelf, async (tx) => {
        const noted = await tx.append({
          kind: 'shelf.noted',
          subject: tx.newSubject('shelf.note'),
          payload: { books: 3 },
          references: [{ role, target }],
        });

        return { eventID: noted.eventID, subject: noted.subject };
      }),
    readNote: async (eventID: string) => {
      const opened = await testHost.read(shelf, (tx) => tx.readPayload(eventID));

      return opened.kind;
    },
    readActivity: () => owner.act('kernel.activity', {}),
    advance: testHost.clock.advance,
  };
}

test('it forgets a result past its age, and keeps a newer one and the record of both', async () => {
  const ctx = await setupTest();
  const old = await ctx.count();

  ctx.advance(29 * 86_400_000);

  const recent = await ctx.count();

  ctx.advance(2 * 86_400_000);

  await waitFor(async () => {
    const result = await ctx.readResult(old);

    expect(result).toStrictEqual({
      kind: 'failed',
      actionID: old,
      reason: 'the record of this action was forgotten',
    });
  });

  const kept = await ctx.readResult(recent);
  const activity = await ctx.readActivity();

  expect(kept).toMatchObject({ kind: 'done', value: { books: 3 } });
  expect(JSON.stringify(activity)).toContain(old);
});

test('it takes whatever quotes an expired result with it, and leaves a copy', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.count();

  const action = { type: 'kernel.action', id: actionID };

  const quote = await ctx.note('quotes', action);
  const quoteOfQuote = await ctx.note('quotes', quote.subject);
  const copy = await ctx.note('copies', quote.subject);

  ctx.advance(31 * 86_400_000);

  await waitFor(async () => {
    const kind = await ctx.readNote(quoteOfQuote.eventID);

    expect(kind).toBe('erased');
  });

  const kinds = await Promise.all([quote, copy].map((note) => ctx.readNote(note.eventID)));

  expect(kinds).toStrictEqual(['erased', 'present']);
});
