import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import type { ReadAct } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { describeMomentForget } from './describe-moment-forget.ts';
import { formatDay } from './format-day.ts';
import { buildMockMomentRead } from './test-utils/build-mock-moment-read.ts';

function setupTest() {
  const stub = buildStubNixie({});
  const read: ReadAct = (name, input) => runRead(stub.nixie, name, input);

  return { stub, read };
}

test.each([
  [1, ['moment-1'], 'It is part of 1 moment, which keeps its place and shows a gap there.'],
  [
    2,
    ['moment-1', 'moment-2'],
    'It is part of 2 moments. Each keeps its place and shows a gap there.',
  ],
])('it says that a message is part of %i', async (_count, momentIDs, sentence) => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.list-holding', { momentIDs, hasToolUses: false });

  const described = await describeMomentForget(
    { type: 'threads.message', id: 'm-1' },
    ctx.read,
    'memory.item',
  );

  expect(described).toStrictEqual({ lines: [{ sentence, items: [] }] });
});

test.each(['threads.message', 'kernel.action', 'memory.item'])(
  'it says of a %s that a tool use which a moment keeps may still hold the words, and what forgets it',
  async (type) => {
    const ctx = setupTest();

    ctx.stub.updateValue('moments.list-holding', { momentIDs: [], hasToolUses: true });

    const described = await describeMomentForget({ type, id: 'one' }, ctx.read, 'memory.item');

    expect(described).toStrictEqual({
      lines: [
        {
          sentence:
            'A tool use that a moment keeps can still hold these words, such as a read of the log. Forget that tool use, or the moment. An imported tool use goes only with its moment.',
          items: [],
        },
      ],
    });
  },
);

test('it says nothing of an action that no moment has', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('moments.list-holding', { momentIDs: [], hasToolUses: false });

  const described = await describeMomentForget(
    { type: 'kernel.action', id: 'a-1' },
    ctx.read,
    'memory.item',
  );

  expect(described).toBeNull();
});

test('it asks nixie nothing about a subject that no moment can have', async () => {
  const ctx = setupTest();

  const described = await describeMomentForget(
    { type: 'garden.bed', id: 'bed-1' },
    ctx.read,
    'memory.item',
  );

  expect(described).toBeNull();
  expect(ctx.stub.calls).toStrictEqual([]);
});

test('it lists every word a moment holds of its own, and forgets the version it read', async () => {
  const ctx = setupTest();
  const atMs = Date.UTC(2026, 9, 2, 9);

  ctx.stub.updateValue(
    'moments.read',
    buildMockMomentRead({
      version: 4,
      note: { text: 'Still true in winter.', atMs },
      reflections: [
        { reflectionID: 'r-1', model: 'claude-test-4', text: 'The order matters.', atMs },
      ],
      items: [
        {
          subject: { type: 'memory.item', id: 'item-1' },
          shortID: 'mem_4k2p',
          words: 'Waters the ferns first',
        },
      ],
    }),
  );

  const described = await describeMomentForget(
    { type: 'moments.moment', id: 'moment-1' },
    ctx.read,
    'memory.item',
  );

  expect(described).toStrictEqual({
    lines: [
      {
        sentence: 'It takes every version of these:',
        items: [
          'The title: How the garden gets watered',
          'Your note: Still true in winter.',
          `The reflection by claude-test-4, ${formatDay(atMs)}: The order matters.`,
          'Its 1 link to memory',
        ],
      },
      {
        sentence:
          'The 3 records of the conversation stay, and so does a message that quotes this moment. Forget each one from the conversation.',
        items: [],
      },
    ],
    forget: { operation: 'moments.forget', input: { momentID: 'moment-1', version: 4 } },
  });
});

test('it reads on until it has each reflection, and never into the conversation', async () => {
  const ctx = setupTest();
  const reflection = { model: 'claude-test-4', atMs: Date.UTC(2026, 9, 2, 9) };

  const pages = [
    buildMockMomentRead({
      reflections: [{ ...reflection, reflectionID: 'r-1', text: 'The order matters.' }],
      entries: [],
      next: 'r1',
    }),
    buildMockMomentRead({
      reflections: [{ ...reflection, reflectionID: 'r-2', text: 'So does the hour.' }],
      next: '7',
    }),
  ];

  const read: ReadAct = (name, input) => {
    const page = pages.shift();

    if (page !== undefined) {
      ctx.stub.updateValue('moments.read', page);
    }

    return ctx.read(name, input);
  };

  const described = await describeMomentForget(
    { type: 'moments.moment', id: 'moment-1' },
    read,
    null,
  );

  expect(described?.lines[0]?.items).toStrictEqual([
    'The title: How the garden gets watered',
    expect.stringContaining('The order matters.'),
    expect.stringContaining('So does the hour.'),
  ]);

  expect(ctx.stub.calls.map((call) => call.input)).toStrictEqual([
    { momentID: 'moment-1' },
    { momentID: 'moment-1', after: 'r1' },
  ]);
});

test('it still offers the forget of a moment that nixie cannot read', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('moments.read', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'damaged' },
  });

  const described = await describeMomentForget(
    { type: 'moments.moment', id: 'moment-1' },
    ctx.read,
    'memory.item',
  );

  expect(described?.forget).toStrictEqual({
    operation: 'moments.forget',
    input: { momentID: 'moment-1', version: 1 },
  });
});

test('it fails when the moment is gone, so the page says it could not check', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('moments.read', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'not-found' },
  });

  await expect(
    describeMomentForget({ type: 'moments.moment', id: 'moment-1' }, ctx.read, 'memory.item'),
  ).rejects.toThrow();
});
