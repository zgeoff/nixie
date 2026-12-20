import { expect, test } from 'bun:test';
import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { ActionID } from '../../types.ts';

async function setupTest() {
  const kit = defineFeature<Record<string, never>>()({
    name: 'shelf',
    subjects: {},
    migrations: [],
  });

  const count = kit.operation({
    description: 'Counts the books.',
    input: z.object({ shelf: z.string() }),
    output: z.object({ books: z.number() }),
    isPrivate: (input) => input.shelf === 'diary',
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Count the books.', fields: [] }),
    apply: () => done({ books: 3 }),
  });

  const testHost = await startTestHost({
    features: [kit.feature({ operations: { 'shelf.count': count } })],
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'helper', label: 'the helper' },
    ],
    policy: (_wired, input) =>
      Promise.resolve({
        kind: JSON.stringify(input.input).includes('ask') ? 'ask' : 'allow',
        reason: { text: 'ruled', credits: [] },
      }),
  });

  const as = (id: string) =>
    testHost.host.capability({ id, label: id }, ['shelf.count', 'kernel.result']);

  return {
    count: async (id: string, shelf: string) => {
      const counted = await as(id).act('shelf.count', { shelf });

      invariant('actionID' in counted, 'a count is recorded');

      return counted;
    },
    readResult: (id: string, actionID: ActionID) => as(id).act('kernel.result', { actionID }),
  };
}

test('it reads what a past action returned', async () => {
  const ctx = await setupTest();
  const counted = await ctx.count('helper', 'attic');
  const read = await ctx.readResult('owner', counted.actionID);

  expect(read).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: { result: counted },
  });
});

test('it reads an action that waits for an answer as asked', async () => {
  const ctx = await setupTest();
  const asked = await ctx.count('helper', 'ask first');
  const read = await ctx.readResult('owner', asked.actionID);

  expect(read).toMatchObject({ kind: 'done', value: { result: { kind: 'asked' } } });
});

test('it keeps a private result from anyone but the actor who asked', async () => {
  const ctx = await setupTest();
  const counted = await ctx.count('helper', 'diary');

  const reads = {
    owner: await ctx.readResult('owner', counted.actionID),
    helper: await ctx.readResult('helper', counted.actionID),
  };

  expect(reads).toMatchObject({
    owner: {
      value: {
        result: {
          kind: 'failed',
          actionID: counted.actionID,
          reason: 'only whoever asked for this may read it',
        },
      },
    },
    helper: { value: { result: { kind: 'done', value: { books: 3 }, isPrivate: true } } },
  });
});

test('it refuses an ID no action has', async () => {
  const ctx = await setupTest();
  const read = await ctx.readResult('owner', toTagged<ActionID>('nothing'));

  expect(read).toMatchObject({ kind: 'refused', refusal: { code: 'unknown-action' } });
});
