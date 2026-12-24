import { expect, test } from 'bun:test';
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

test('it tells of each transcript a thread opens and of the one that was erased', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' }, { text: 'Hello again.' });

  await ctx.say('Hi.');
  await ctx.settle();

  const first = await ctx.readTranscriptRef('bed');

  await ctx.startFresh();
  await ctx.say('Hi again.');
  await ctx.settle();

  const second = await ctx.readTranscriptRef('bed');

  await ctx.eraseTranscript('bed');

  expect(ctx.opened).toStrictEqual([
    { feature: 'garden', threadID: 'bed', opened: first, endedID: null },
    { feature: 'garden', threadID: 'bed', opened: second, endedID: first?.id ?? '' },
    { feature: 'garden', threadID: 'bed', opened: null, endedID: second?.id ?? '' },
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

test('it shows each request of a thread before its bytes leave, with what the body quotes', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' });

  const messageID = await ctx.say('The gate code is 4417.');

  await ctx.settle();

  const [copy] = ctx.sent;

  expect({ ...copy, body: new TextDecoder().decode(copy?.body) }).toStrictEqual({
    feature: 'garden',
    threadID: 'bed',
    requestID: ctx.priced[0]?.requestID ?? '',
    url: 'https://models.garden.test/v1',
    body: ctx.sentBodies[0] ?? '',
    sources: expect.toIncludeSameMembers([
      { type: 'agent.thread', id: 'bed' },
      { type: 'threads.message', id: messageID },
    ]),
  });
});

test('it names what an earlier tool result copied as a source of each later request', async () => {
  const ctx = await setupTest();

  const seed = { type: 'garden.season', id: 'seed-list' } as const;

  ctx.hooks.quotes = [seed];

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { text: 'Dug.' },
    { text: 'Yes.' },
  );

  await ctx.say('Dig the north bed.');
  await ctx.settle();
  await ctx.say('Is it dug?');
  await ctx.settle();

  expect(
    ctx.sent.map((copy) => copy.sources.some((source) => source.id === seed.id)),
  ).toStrictEqual([false, true, true]);
});

test('it names the file of a picture that the request shows as a source', async () => {
  const ctx = await setupTest();

  ctx.hooks.files.set('leaf', {
    name: 'leaf.png',
    mediaType: 'image/png',
    bytes: new Uint8Array([1]),
  });

  ctx.hooks.attached.set('Look.', { files: [{ fileID: 'leaf' }] });
  ctx.script({ text: 'A leaf.' });

  await ctx.say('Look.');
  await ctx.settle();

  expect(ctx.sent[0]?.sources).toIncludeAllMembers([{ type: 'files.file', id: 'leaf' }]);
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

test('it names what the prompt quotes as a source of each request of the transcript', async () => {
  const ctx = await setupTest();
  const gate = await ctx.openGate();

  ctx.hooks.promptSources = [gate];

  ctx.script({ text: 'Hello.' }, { text: 'Hello again.' });

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.say('Hi again.');
  await ctx.settle();

  expect(
    ctx.sent.map((copy) => copy.sources.filter((source) => source.id === gate.id)),
  ).toStrictEqual([[gate], [gate]]);
});

test("it asks for a summary in the feature's own words, and names what they quote", async () => {
  const ctx = await setupTest({
    contextWindow: 1000,
    renderCompaction: (threadID, words) => ({
      text: `Sum up ${threadID} in ${String(words)} words.`,
      sources: [{ type: 'garden.season', id: 'seed-list' }],
    }),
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

  expect({
    asked: ctx.requests[1]?.messages.at(-1),
    quoting: ctx.sent.map((copy) => copy.sources.some((source) => source.id === 'seed-list')),
  }).toStrictEqual({
    asked: {
      role: 'user',
      text: expect.stringMatching(
        /^<system-message type="compaction"[^>]*>\nSum up bed in \d+ words\.\n<\/system-message/u,
      ),
    },
    quoting: [false, true, false],
  });
});
