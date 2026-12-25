import { expect, test } from 'bun:test';
import type { EventEnvelope } from '../core-tier/types.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { buildTestShed } from './test-utils/build-test-shed.ts';
import type { ShedOutside } from './test-utils/build-test-shed.ts';

async function setupTest() {
  const outside: ShedOutside = {
    digs: 0,
    dig: () => Promise.resolve('dug'),
    tools: 0,
    counting: () => {},
    pinning: () => {},
    inspected: () => {},
  };

  // Which ruling a note gets, which a test sets.
  const rulings: { note: 'allow' | 'ask' } = { note: 'allow' };

  const testHost = await startTestHost({
    features: [buildTestShed(outside)],
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.operation === 'shed.note' ? rulings.note : 'allow',
        reason: { text: 'ask before pinning', credits: [] },
      }),
    scrubText: (text) => text.replaceAll('hunter2', '[cut]'),
  });

  return {
    ...testHost,
    outside,
    rulings,
    you: testHost.capability(),
    readDescribed: async () => {
      const controller = new AbortController();

      const described: Pick<EventEnvelope, 'clear'>[] = [];

      for await (const event of testHost
        .capability(undefined, { inspection: true })
        .follow(0, controller.signal)) {
        if (event.kind === 'kernel.action-described') {
          described.push({ clear: event.clear });
        }

        if (event.kind === 'kernel.action-settled') {
          controller.abort();
        }
      }

      const payloads = await testHost.readKindPayloads('kernel.action-described');

      return { described, payloads };
    },
  };
}

test('it keeps the words of a note with a mark that the note changed data', async () => {
  const ctx = await setupTest();

  await ctx.you.act('shed.note', { text: 'the key is under the pot' });

  const read = await ctx.readDescribed();

  expect(read).toStrictEqual({
    described: [{ clear: { changesData: true } }],
    payloads: [
      {
        kind: 'present',
        payload: {
          sentence: 'Pin a note.',
          fields: [{ label: 'Note', value: 'the key is under the pot' }],
        },
      },
    ],
  });
});

test('it cuts a known secret from the words it keeps', async () => {
  const ctx = await setupTest();

  await ctx.you.act('shed.note', { text: 'the shed code is hunter2' });

  const read = await ctx.readDescribed();

  expect(read.payloads).toStrictEqual([
    {
      kind: 'present',
      payload: {
        sentence: 'Pin a note.',
        fields: [{ label: 'Note', value: 'the shed code is [cut]' }],
      },
    },
  ]);
});

test('it keeps the words of a note that waits for an answer with no mark, because it changed nothing yet', async () => {
  const ctx = await setupTest();

  ctx.rulings.note = 'ask';

  await ctx.you.act('shed.note', { text: 'the key is under the pot' });

  const read = await ctx.readDescribed();

  expect(read.described).toStrictEqual([{ clear: {} }]);
});

test('it keeps the words of a note that is posted', async () => {
  const ctx = await setupTest();

  await ctx.you.act('shed.post', { text: 'the key is under the pot' });

  const read = await ctx.readDescribed();

  expect(read).toStrictEqual({
    described: [{ clear: { changesData: true } }],
    payloads: [
      {
        kind: 'present',
        payload: {
          sentence: 'Post a note.',
          fields: [{ label: 'Note', value: 'the key is under the pot' }],
        },
      },
    ],
  });
});

test('it keeps the words of a note whose apply throws', async () => {
  const ctx = await setupTest();

  ctx.outside.pinning = () => {
    throw new Error('the door is jammed');
  };

  const result = await ctx.you.act('shed.note', { text: 'the key is under the pot' });
  const read = await ctx.readDescribed();

  expect({ result, described: read.described }).toStrictEqual({
    result: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: 'the door is jammed',
    },
    described: [{ clear: { changesData: true } }],
  });
});

test('it keeps no words of an action that takes a secret', async () => {
  const ctx = await setupTest();

  await ctx.you.act('shed.relock', { door: 'north', code: '4821' });

  const read = await ctx.readDescribed();

  expect(read).toStrictEqual({ described: [], payloads: [] });
});
