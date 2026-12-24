import { expect, test } from 'bun:test';
import type { ModelEvent, ModelProvider } from '../../types.ts';
import type { ScriptedReply } from '../test-utils/build-scripted-provider.ts';
import { createFakeGuests } from '../test-utils/create-fake-guests.ts';
import { startGarden } from '../test-utils/start-garden.ts';
import type { GardenOptions } from '../test-utils/types.ts';
import type { NoAnswer } from './types.ts';

function setupTest(options: GardenOptions = {}) {
  return startGarden(options);
}

test('it sends one request with no tools, and returns only the text', async () => {
  const ctx = await setupTest();

  ctx.script({
    text: 'Runner beans.',
    usage: { inputTokens: 12, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 4 },
  });

  const answered = await ctx.ask({ prompt: 'What climbs the canes?', maxTokens: 64 });

  expect({ answered, requests: ctx.requests }).toStrictEqual({
    answered: { kind: 'answered', text: 'Runner beans.' },
    requests: [
      {
        cacheKey: expect.toStartWith('ask-'),
        system: 'You name what is in a bed.',
        tools: [],
        messages: [{ role: 'user', text: 'What climbs the canes?' }],
        maxTokens: 64,
      },
    ],
  });
});

test.each<[string, ScriptedReply, NoAnswer]>([
  ['it reached its limit', { text: 'Runner be', stop: 'output_cap' }, 'cut-short'],
  ['it refused', { text: 'I would rather not.', stop: 'refusal' }, 'failed'],
  [
    'it asked for a tool',
    { text: 'Let me look.', toolUses: [{ name: 'garden_dig', input: {} }] },
    'failed',
  ],
  ['it is blank', { text: ' \n' }, 'failed'],
  ['the request failed', { fail: { error: 'rate_limit', detail: 'too many' } }, 'failed'],
])('it drops an answer when %s, and says why', async (_name, reply, reason) => {
  const ctx = await setupTest();

  ctx.script(reply);

  const answered = await ctx.ask();

  expect(answered).toStrictEqual({ kind: 'none', reason });
});

test('it drops an answer that holds a known secret', async () => {
  const ctx = await setupTest({ secret: 'marrow-9931' });

  ctx.script({ text: 'The shed opens with marrow-9931.' });

  const answered = await ctx.ask();

  expect(answered).toStrictEqual({ kind: 'none', reason: 'secret' });
});

test('it cuts each known secret out of the question before it leaves', async () => {
  const ctx = await setupTest({ secret: 'marrow-9931' });

  ctx.script({ text: 'A shed.' });

  await ctx.ask({ system: 'The code is marrow-9931.', prompt: 'What does marrow-9931 open?' });

  expect(ctx.requests.map((request) => [request.system, request.messages])).toStrictEqual([
    ['The code is [secret].', [{ role: 'user', text: 'What does [secret] open?' }]],
  ]);
});

test('it has no model for a role that the user picked none for, and leaves no record', async () => {
  const ctx = await setupTest();
  const answered = await ctx.ask({ role: 'enormous' });

  expect({ answered, priced: ctx.priced, requests: ctx.requests }).toStrictEqual({
    answered: { kind: 'none', reason: 'no-model' },
    priced: [],
    requests: [],
  });
});

test('it has no model on a nixie that runs none', async () => {
  const ctx = await setupTest({ runsNoModel: true });
  const answered = await ctx.ask();

  expect(answered).toStrictEqual({ kind: 'none', reason: 'no-model' });
});

test('it has no model while the rules refuse the place it is at', async () => {
  const ctx = await setupTest();

  ctx.model.isAllowed = false;

  const answered = await ctx.ask();

  expect(answered).toStrictEqual({ kind: 'none', reason: 'no-model' });
});

test('it sends nothing on words that were read before a forget', async () => {
  const ctx = await setupTest();
  const messageID = await ctx.say('My locker code is 4417.', false);

  await ctx.forget(messageID);

  ctx.script({ text: 'The locker code is 4417.' });

  const answered = await ctx.ask({
    prompt: 'What is the code in "My locker code is 4417."?',

    // the words were read when nothing was forgotten yet
    lastForgetSeq: 0,
  });

  expect({ answered, requests: ctx.requests }).toStrictEqual({
    answered: { kind: 'none', reason: 'forgotten' },
    requests: [],
  });
});

test('it gives forgotten when something is forgotten in the last instant of the ask', async () => {
  const held: { forget: () => Promise<unknown> } = { forget: () => Promise.resolve() };

  const provider: ModelProvider = {
    async *stream(): AsyncGenerator<ModelEvent> {
      await held.forget();

      yield {
        kind: 'answer',
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: 'The locker code is 4417.' }],
          source: { provider: 'scripted', api: 'scripted', model: 'scripted' },
        },
        stop: 'end',
      };
    },
  };

  const ctx = await setupTest({ provider });
  const messageID = await ctx.say('My locker code is 4417.', false);

  held.forget = () => ctx.forget(messageID);

  const answered = await ctx.ask({ prompt: 'What is the code in "My locker code is 4417."?' });

  expect({ answered, ends: ctx.priced.map((end) => end.purpose) }).toStrictEqual({
    answered: { kind: 'none', reason: 'forgotten' },
    ends: ['ask'],
  });
});

test('it gives forgotten when something is forgotten while the sandbox of the ask closes', async () => {
  const guests = createFakeGuests();

  const ctx = await setupTest({ guests });
  const messageID = await ctx.say('My locker code is 4417.', false);

  guests.closing = async () => {
    await ctx.forget(messageID);
  };

  ctx.script({ text: 'The code is 4417.' });

  const answered = await ctx.ask();

  expect(answered).toStrictEqual({ kind: 'none', reason: 'forgotten' });
});

test('it keeps an answer that came in time when the sandbox takes a minute to close', async () => {
  const guests = createFakeGuests();

  const ctx = await setupTest({ guests });

  guests.closing = async () => {
    ctx.clock.advance(60_000);

    await ctx.settle();
  };

  ctx.script({ text: 'Beans.' });

  const answered = await ctx.ask();

  expect(answered).toStrictEqual({ kind: 'answered', text: 'Beans.' });
});

test('it counts what a stopped ask used when its provider tells it 5 seconds later', async () => {
  const usage = { inputTokens: 12, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 4 };
  const asked = Promise.withResolvers<void>();
  const told = Promise.withResolvers<void>();

  const provider: ModelProvider = {
    async *stream(): AsyncGenerator<ModelEvent> {
      asked.resolve();

      await told.promise;

      yield { kind: 'failed', error: 'unknown', detail: 'stopped', usage };
    },
  };

  const ctx = await setupTest({ provider });

  const work = new AbortController();

  const asking = ctx.ask({ signal: work.signal });

  await asked.promise;

  work.abort();

  await ctx.settle();

  ctx.clock.advance(5000);
  told.resolve();

  await asking;

  expect(ctx.priced.map((end) => [end.cutBy, end.usage])).toStrictEqual([['asker', usage]]);
});

test('it cuts an ask that is still out when something is forgotten', async () => {
  const ctx = await setupTest();
  const messageID = await ctx.say('My locker code is 4417.', false);

  const reply = ctx.scriptHeld({ text: 'The code is 4417.' });
  const asking = ctx.ask();

  await reply.entered;

  await ctx.forget(messageID);

  const answered = await asking;

  expect(answered).toStrictEqual({ kind: 'none', reason: 'forgotten' });
});

test('it stops with the work that asks', async () => {
  const ctx = await setupTest();

  const work = new AbortController();

  const reply = ctx.scriptHeld({ text: 'Runner beans.' });
  const asking = ctx.ask({ signal: work.signal });

  await reply.entered;

  work.abort();

  const answered = await asking;

  expect(answered).toStrictEqual({ kind: 'none', reason: 'stopped' });
});

test('it fails 60 seconds after its place comes, however long it waited for one', async () => {
  const ctx = await setupTest({ asksAtOnce: 1 });

  const first = ctx.scriptHeld({ text: 'Beans.' });
  const second = ctx.scriptHeld({ text: 'Peas.' });
  const asking = ctx.ask({ prompt: 'first' });

  await first.entered;

  const waiting = ctx.ask({ prompt: 'second' });

  ctx.clock.advance(50_000);
  first.release();

  const answered = await asking;

  await second.entered;

  ctx.clock.advance(50_000);

  await ctx.settle();

  const requestsBeforeLimit = ctx.priced.length;

  ctx.clock.advance(10_000);

  // The end of a request that was cut may still come, for a moment.
  await ctx.settle();

  ctx.clock.advance(6000);

  expect({ answered, requestsBeforeLimit, late: await waiting }).toStrictEqual({
    answered: { kind: 'answered', text: 'Beans.' },
    requestsBeforeLimit: 1,
    late: { kind: 'none', reason: 'failed' },
  });
});

test('it tells whoever prices requests of each ask that left once, with why it failed', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      text: 'Beans.',
      usage: { inputTokens: 12, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 4 },
    },
    { fail: { error: 'auth', detail: 'bad key' } },
    { text: ' ' },
  );

  await ctx.ask();
  await ctx.ask();
  await ctx.ask();

  expect(ctx.priced).toStrictEqual([
    {
      feature: 'garden',
      purpose: 'ask',
      threadID: null,
      turnID: null,
      run: null,
      requestID: expect.toBeString(),
      startedAtMs: expect.toBeNumber(),
      startedSeq: expect.toBeNumber(),
      provider: 'greenhouse',
      model: 'greenhouse-1',
      error: null,
      usage: { inputTokens: 12, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 4 },
      isFree: false,
    },
    {
      feature: 'garden',
      purpose: 'ask',
      threadID: null,
      turnID: null,
      run: null,
      requestID: expect.toBeString(),
      startedAtMs: expect.toBeNumber(),
      startedSeq: expect.toBeNumber(),
      provider: 'greenhouse',
      model: 'greenhouse-1',
      error: 'auth',
      usage: null,
      isFree: false,
    },
    expect.toContainEntries([
      ['purpose', 'ask'],
      ['error', 'unknown'],
    ]),
  ]);
});

test('it answers when the hook that prices it throws', async () => {
  const ctx = await setupTest({
    onRequestPriced: () => {
      throw new Error('the till is shut');
    },
  });

  ctx.script({ text: 'Beans.' });

  const answered = await ctx.ask();

  expect({
    answered,
    open: await ctx.readAgent((tx) =>
      tx.db.selectFrom('agent_asks').select('request_id').execute(),
    ),
  }).toStrictEqual({
    answered: { kind: 'answered', text: 'Beans.' },
    open: [],
  });
});

test('it never shows an ask to whoever keeps copies of requests', async () => {
  const urls: string[] = [];

  const ctx = await setupTest({
    sendsBytes: true,
    onRequestSent: (sent) => {
      urls.push(sent.url);
    },
  });

  ctx.script({ text: 'Beans.' });

  await ctx.ask();

  expect({ sent: ctx.sentBodies.length, urls }).toStrictEqual({ sent: 1, urls: [] });
});

test('it removes the sandbox of an ask once it ends', async () => {
  const guests = createFakeGuests();

  const ctx = await setupTest({ guests });

  ctx.script({ text: 'Beans.' });

  await ctx.ask();

  expect(guests.log).toStrictEqual([
    expect.toStartWith('open ask-'),
    expect.toStartWith('close ask-'),
    expect.toStartWith('remove ask-'),
  ]);
});

test('it removes a sandbox that finishes opening after its ask was stopped', async () => {
  const guests = createFakeGuests();
  const opening = Promise.withResolvers<void>();
  const reached = Promise.withResolvers<void>();

  guests.opening = () => {
    reached.resolve();

    return opening.promise;
  };

  const ctx = await setupTest({ guests });

  const work = new AbortController();

  const asking = ctx.ask({ signal: work.signal });

  await reached.promise;

  work.abort();

  await ctx.settle();

  // The harness still waits for its sandbox, so the ask ends once the moment for a late end is over.
  ctx.clock.advance(6000);

  const answered = await asking;

  opening.resolve();

  await ctx.settle();

  expect({ answered, log: guests.log }).toStrictEqual({
    answered: { kind: 'none', reason: 'stopped' },
    log: [expect.toStartWith('open ask-'), expect.toStartWith('remove ask-')],
  });
});

test('it ends an ask that a crash cut off as the next host starts, and removes its sandbox', async () => {
  const guests = createFakeGuests();

  const ctx = await setupTest({ guests });

  const reply = ctx.scriptHeld({ text: 'Beans.' });

  // Nobody waits for an ask of a host that crashed.
  void ctx.ask();

  await reply.entered;

  await ctx.crashNow();

  expect({
    open: await ctx.readAgent((tx) =>
      tx.db.selectFrom('agent_asks').select('request_id').execute(),
    ),
    removed: guests.log.filter((line) => line.startsWith('remove ask-')).length,
    ends: ctx.priced.map((end) => [end.purpose, end.cutBy, end.error]),
  }).toStrictEqual({ open: [], removed: 1, ends: [['ask', 'restart', null]] });
});
