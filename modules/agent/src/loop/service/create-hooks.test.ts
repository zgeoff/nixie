import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startGarden } from '../test-utils/start-garden.ts';
import type { GardenOptions } from '../test-utils/types.ts';
import type { OpenedTranscript, SentCopy } from '../types.ts';

async function setupTest(options: GardenOptions = {}) {
  const opened: OpenedTranscript[] = [];
  const sent: SentCopy[] = [];

  const garden = await startGarden({
    sendsBytes: true,
    onTranscriptOpened: (one) => {
      opened.push(one);
    },
    onRequestSent: (one) => {
      sent.push(one);
    },
    ...options,
  });

  return { ...garden, opened, sent };
}

test('it tells of each transcript a thread opens and of the one it takes the place of', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' }, { text: 'Hello again.' });

  await ctx.say('Hi.');
  await ctx.settle();

  const first = await ctx.readTranscriptRef('bed');

  await ctx.startFresh();
  await ctx.say('Hi again.');
  await ctx.settle();

  const second = await ctx.readTranscriptRef('bed');

  invariant(first !== null && second !== null, 'the thread opened two transcripts');

  expect(ctx.opened).toStrictEqual([
    { feature: 'garden', threadID: 'bed', opened: first, endedID: null },
    { feature: 'garden', threadID: 'bed', opened: second, endedID: first.id },
  ]);
});

test('it keeps a transcript whose hook throws', async () => {
  const ctx = await setupTest({
    onTranscriptOpened: () => {
      throw new Error('the gate is stuck');
    },
  });

  ctx.script({ text: 'Hello.' });

  await ctx.say('Hi.');
  await ctx.settle();

  const transcript = await ctx.readTranscriptRef('bed');

  expect(transcript).toStrictEqual({
    id: expect.toBeString(),
    openedSeq: expect.toBeNumber(),
  });
});

test('it shows each request of a thread before its bytes leave', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' });

  await ctx.say('The gate code is 4417.');
  await ctx.settle();

  const [copy] = ctx.sent;

  expect({ ...copy, body: new TextDecoder().decode(copy?.body) }).toStrictEqual({
    feature: 'garden',
    threadID: 'bed',
    requestID: ctx.priced[0]?.requestID ?? '',
    url: 'https://models.garden.test/v1',
    body: ctx.sentBodies[0] ?? '',
  });
});

test('it sends the request when the hook that sees it throws', async () => {
  const ctx = await setupTest({
    onRequestSent: () => {
      throw new Error('the disk is full');
    },
  });

  ctx.script({ text: 'Hello.' });

  await ctx.say('Hi.');
  await ctx.settle();

  expect({ sent: ctx.sentBodies.length, log: await ctx.readLog() }).toStrictEqual({
    sent: 1,
    log: ['said: Hello.', 'turn finished'],
  });
});

test("it asks for a summary in the feature's own words, inside the same element", async () => {
  const ctx = await setupTest({
    contextWindow: 1000,
    renderCompaction: (threadID, words) => `Sum up ${threadID} in ${String(words)} words.`,
  });

  ctx.script(
    {
      text: 'Hello.',
      usage: { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    },
    { text: 'They said hi.' },
    { text: 'Hello again.' },
  );

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.say('Hi again.');
  await ctx.settle();

  expect(ctx.requests[1]?.messages.at(-1)).toStrictEqual({
    role: 'user',
    text: expect.stringMatching(
      /^<system-message type="compaction"[^>]*>\nSum up bed in \d+ words\.\n<\/system-message/u,
    ),
  });
});
