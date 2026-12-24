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

test.each([true, false])(
  'it keeps the words of a note with a private mark of %p, as the operation judges its input',
  async (isPrivate) => {
    const ctx = await setupTest();

    await ctx.you.act('shed.note', { text: 'the key is under the pot', isPrivate });

    const read = await ctx.readDescribed();

    expect(read).toStrictEqual({
      described: [{ clear: { isPrivate, changesData: true } }],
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
  },
);

test('it marks the words of an operation that judges nothing private as not private', async () => {
  const ctx = await setupTest();

  await ctx.you.act('shed.dig', { bed: 'north' });

  const read = await ctx.readDescribed();

  expect(read.described).toStrictEqual([{ clear: { isPrivate: false, changesData: true } }]);
});

test('it marks the words of a note private when the note is asked about, though its input is not private', async () => {
  const ctx = await setupTest();

  ctx.rulings.note = 'ask';

  await ctx.you.act('shed.note', { text: 'the key is under the pot', isPrivate: false });

  const read = await ctx.readDescribed();

  expect(read.described).toStrictEqual([{ clear: { isPrivate: true } }]);
});

test('it marks the words of a note private when the note is posted, though its input is not private', async () => {
  const ctx = await setupTest();

  await ctx.you.act('shed.post', { text: 'the key is under the pot', isPrivate: false });

  const read = await ctx.readDescribed();

  expect(read).toStrictEqual({
    described: [{ clear: { isPrivate: true, changesData: true } }],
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

test('it marks a note and its result private when its apply throws, though its input is not private', async () => {
  const ctx = await setupTest();

  ctx.outside.pinning = () => {
    throw new Error('the door is jammed');
  };

  const result = await ctx.you.act('shed.note', {
    text: 'the key is under the pot',
    isPrivate: false,
  });

  const read = await ctx.readDescribed();

  expect({ result, described: read.described }).toStrictEqual({
    result: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: 'the door is jammed',
      isPrivate: true,
    },
    described: [{ clear: { isPrivate: true, changesData: true } }],
  });
});
