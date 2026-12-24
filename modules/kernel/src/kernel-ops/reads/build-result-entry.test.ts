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

  const label = kit.operation({
    description: 'Labels a shelf.',
    input: z.object({ text: z.string() }),
    output: z.null(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({
      sentence: 'Label the shelf.',
      fields: [{ label: 'Text', value: input.text, edit: { path: ['text'], kind: 'text' } }],
    }),
    apply: () => done(null),
  });

  const unlock = kit.operation({
    description: 'Unlocks the case.',
    input: z.object({ code: z.string().regex(/^[\w-]+$/u) }),
    output: z.null(),
    secret: { input: ['code'] },
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Unlock the case.', fields: [] }),
    apply: () => done(null),
  });

  const copiesByTitle = z.record(z.string(), z.number());
  const stocktake = z.object({ copies: copiesByTitle });

  const stock = kit.operation({
    description: 'Counts the copies of each title.',
    input: stocktake,
    output: stocktake,
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Count the copies.', fields: [] }),
    apply: (_tx, input) => done({ copies: input.copies }),
  });

  const settling = { isDamaged: false };

  const testHost = await startTestHost({
    features: [
      kit.feature({
        operations: {
          'shelf.count': count,
          'shelf.label': label,
          'shelf.stock': stock,
          'shelf.unlock': unlock,
        },
      }),
    ],
    resultsKeptMs: 31_536_000_000,
    scrubText: (text) => text.replaceAll('violet-key', '[cut]'),
    scrubPayload: (event) =>
      settling.isDamaged && event.kind === 'kernel.action-settled'
        ? { result: { kind: 'done', actionID: 'act-1', sources: [] } }
        : event.payload,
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
    testHost.host.capability({ id, label: id }, [
      'shelf.count',
      'shelf.label',
      'shelf.stock',
      'shelf.unlock',
      'kernel.answer',
      'kernel.forget',
      'kernel.questions',
      'kernel.result',
    ]);

  return {
    settling,
    count: async (id: string, shelf: string) => {
      const counted = await as(id).act('shelf.count', { shelf });

      invariant('actionID' in counted, 'a count is recorded');

      return counted;
    },
    label: async (text: string) => {
      const labelled = await as('helper').act('shelf.label', { text });

      invariant('actionID' in labelled, 'a label is recorded');

      return labelled.actionID;
    },
    stock: async (copies: Readonly<Record<string, number>>) => {
      const stocked = await as('helper').act('shelf.stock', { copies });

      invariant('actionID' in stocked, 'a stocktake is recorded');

      return stocked.actionID;
    },
    unlock: async (code: string) => {
      const unlocked = await as('helper').act('shelf.unlock', { code });

      invariant('actionID' in unlocked, 'an unlock is recorded');

      return unlocked.actionID;
    },
    approveWithText: async (text: string) => {
      const open = await as('owner').act('kernel.questions', { state: 'open' });

      invariant(open.kind === 'done', `the questions read ended ${open.kind}`);

      const [question] = open.value;

      invariant(question?.description.kind === 'drawn', 'one open question has its description');

      await as('owner').act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
        edits: [{ path: ['text'], value: text }],
      });
    },
    forget: (actionID: ActionID) =>
      as('owner').act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } }),
    expireResults: async () => {
      testHost.clock.advance(31_536_000_000);

      await testHost.runWorker('kernel.result-expiry');
    },
    readInput: async (id: string, actionID: ActionID) => {
      const read = await as(id).act('kernel.result', { actionID });

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      return read.value.input;
    },
    readResult: (id: string, actionID: ActionID) => as(id).act('kernel.result', { actionID }),
  };
}

test('it reads what a past action was given and returned', async () => {
  const ctx = await setupTest();
  const counted = await ctx.count('helper', 'attic');
  const read = await ctx.readResult('owner', counted.actionID);

  expect(read).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: {
      result: counted,
      input: { kind: 'present', value: { shelf: 'attic' } },
      card: null,
    },
  });
});

test('it reads a done result with no value as failed', async () => {
  const ctx = await setupTest();

  ctx.settling.isDamaged = true;

  const counted = await ctx.count('helper', 'attic');

  ctx.settling.isDamaged = false;

  const read = await ctx.readResult('owner', counted.actionID);

  expect(read).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: {
      result: {
        kind: 'failed',
        actionID: counted.actionID,
        reason: 'the record of this action is unreadable',
      },
      input: { kind: 'private' },
      card: null,
    },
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
          isPrivate: true,
        },
      },
    },
    helper: { value: { result: { kind: 'done', value: { books: 3 }, isPrivate: true } } },
  });
});

test('it offers nothing private to open once a private result was forgotten', async () => {
  const ctx = await setupTest();
  const counted = await ctx.count('helper', 'diary');

  await ctx.forget(counted.actionID);

  const read = await ctx.readResult('owner', counted.actionID);

  expect(read).toMatchObject({ kind: 'done', value: { input: { kind: 'forgotten' } } });
  expect(JSON.stringify(read)).not.toInclude('isPrivate');
});

test('it keeps a private input from everyone, the actor who asked too', async () => {
  const ctx = await setupTest();
  const counted = await ctx.count('helper', 'diary');

  const inputs = {
    owner: await ctx.readInput('owner', counted.actionID),
    helper: await ctx.readInput('helper', counted.actionID),
  };

  expect(inputs).toStrictEqual({
    owner: { kind: 'private' },
    helper: { kind: 'private' },
  });
});

test('it keeps a private input closed once its result expired', async () => {
  const ctx = await setupTest();
  const counted = await ctx.count('helper', 'diary');

  await ctx.expireResults();

  const input = await ctx.readInput('owner', counted.actionID);

  expect(input).toStrictEqual({ kind: 'private' });
});

test('it opens the input of an action that waits only when its operation marks nothing private', async () => {
  const ctx = await setupTest();
  const counting = await ctx.count('helper', 'ask first');
  const labelling = await ctx.label('ask about roses');

  const inputs = {
    mayBePrivate: await ctx.readInput('owner', counting.actionID),
    neverPrivate: await ctx.readInput('owner', labelling),
  };

  expect(inputs).toStrictEqual({
    mayBePrivate: { kind: 'private' },
    neverPrivate: { kind: 'present', value: { text: 'ask about roses' } },
  });
});

test('it reads the input the user edited an action to', async () => {
  const ctx = await setupTest();
  const labelling = await ctx.label('ask about roses');

  await ctx.approveWithText('Tulips');

  const input = await ctx.readInput('owner', labelling);

  expect(input).toStrictEqual({ kind: 'present', value: { text: 'Tulips' } });
});

test('it says that a forgotten input was forgotten, a private one too', async () => {
  const ctx = await setupTest();
  const counted = await ctx.count('helper', 'diary');

  await ctx.forget(counted.actionID);

  const input = await ctx.readInput('owner', counted.actionID);

  expect(input).toStrictEqual({ kind: 'forgotten' });
});

test('it reads a mark in place of a secret field whose schema takes no space', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.unlock('4417');
  const input = await ctx.readInput('owner', actionID);

  expect(input).toStrictEqual({
    kind: 'present',
    value: { code: expect.stringMatching(/^nixie-keeps-no-copy/u) },
  });
});

test('it cuts a secret nixie knows out of an input', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.label('open with violet-key');
  const input = await ctx.readInput('owner', actionID);

  expect(input).toStrictEqual({ kind: 'present', value: { text: 'open with [cut]' } });
});

test('it cuts a secret nixie knows out of the field names of an input and a result', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.stock({ 'violet-key': 2, Tulips: 1 });
  const read = await ctx.readResult('owner', actionID);

  expect(read).toMatchObject({
    value: {
      input: { kind: 'present', value: { copies: { '[cut]': 2, Tulips: 1 } } },
      result: { kind: 'done', value: { copies: { '[cut]': 2, Tulips: 1 } } },
    },
  });
});

test('it refuses an ID no action has', async () => {
  const ctx = await setupTest();
  const read = await ctx.readResult('owner', toTagged<ActionID>('nothing'));

  expect(read).toMatchObject({ kind: 'refused', refusal: { code: 'unknown-action' } });
});
