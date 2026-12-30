import { expect, test } from 'bun:test';
import { z } from 'zod';
import type { ContextSource, ModelEvent, ModelProvider, TurnFailure } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import { buildScriptedProvider } from '../test-utils/build-scripted-provider.ts';
import type { ScriptedReply } from '../test-utils/build-scripted-provider.ts';
import { buildNoteTool } from '../test-utils/build-scripted-surface.ts';
import type { ScriptedTool } from '../test-utils/build-scripted-surface.ts';
import { startGarden } from '../test-utils/start-garden.ts';
import type { GardenOptions } from '../test-utils/types.ts';
import { formatClockText } from '../time/format-clock-text.ts';

async function setupTest(options: GardenOptions = {}) {
  const warnings: unknown[] = [];

  const garden = await startGarden({
    ...options,
    log: (event, fields, level) => {
      if (level === 'warn') {
        warnings.push({ event, fields });
      }
    },
  });

  return {
    ...garden,
    warnings,
    readRenewals: async () => {
      const records = await garden.readRecords();

      return records.flatMap((record) => (record.kind === 'renewed' ? [record.reason] : []));
    },
    readPurposes: async (threadID = 'bed') => {
      const records = await garden.readRecords(threadID);

      return records.flatMap((record) =>
        record.kind === 'request-started' ? [record.purpose] : [],
      );
    },

    // How each request ended that got no answer.
    readRequestOutcomes: async () => {
      const records = await garden.readRecords();

      return records.flatMap((record) => (record.kind === 'request-ended' ? [record.outcome] : []));
    },
  };
}

test('it sends the next message on the same transcript, after its own reply', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' }, { text: 'Tea it is.' });

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.say('Tea?');
  await ctx.settle();

  expect(ctx.requests[1]?.messages.map((message) => message.role)).toStrictEqual([
    'user',
    'assistant',
    'user',
  ]);
});

test('it gives a context source the shown items it gave on the transcript, after a restart too', async () => {
  const queries: (readonly string[])[] = [];

  const readMemory: ContextSource = (query) => {
    queries.push(query.givenItems);

    return Promise.resolve([
      {
        title: 'Memory',
        text: 'Robin likes tea.',
        shownItems: ['memory:k3f9@1'],
      },
    ]);
  };

  const ctx = await setupTest({ readContext: () => [readMemory] });

  ctx.script({ text: 'Hello.' }, { text: 'Tea.' });

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.restart();
  await ctx.say('Tea?');
  await ctx.settle();

  expect(queries).toStrictEqual([[], ['memory:k3f9@1']]);
});

test('it rebuilds the transcript for a request refused for its size and answers the turn on it, with no summary asked for', async () => {
  const ctx = await setupTest({
    tools: [buildNoteTool()],
    readContext: () => [
      () => Promise.resolve([{ title: 'Memory', text: 'Robin shops on Saturdays.' }]),
    ],
  });

  ctx.script(
    { text: 'Good morning.' },
    { toolUses: [{ name: 'notes_write', input: { text: 'a very long price list' } }] },
    { fail: { error: 'overflow', detail: 'prompt is too long' } },
    { text: 'It opens at eight.' },
  );

  await ctx.appendRecord({
    kind: LOOP_KINDS.compacted,
    clear: { turnID: null, requestID: null, zone: null },
    payload: { summary: 'Robin keeps bees.' },
  });

  await ctx.say('Morning.');
  await ctx.settle();
  await ctx.say('When does the market open?', false);
  await ctx.say('And where is it?');
  await ctx.settle();

  const purposes = await ctx.readPurposes();
  const log = await ctx.readLog();

  expect({ purposes, rebuilt: ctx.requests[3]?.messages, last: log.at(-2) }).toStrictEqual({
    purposes: ['turn', 'turn', 'turn', 'turn'],
    rebuilt: [
      { role: 'user', text: expect.stringContaining('Robin keeps bees.') },
      {
        role: 'user',
        text: expect.stringMatching(
          /These are the recent messages of this thread, oldest first:[^]*Morning\.[^]*Good morning\./u,
        ),
      },
      { role: 'user', text: expect.stringContaining('Robin shops on Saturdays.') },
      { role: 'user', text: expect.stringContaining('When does the market open?') },
      { role: 'user', text: expect.stringContaining('And where is it?') },
    ],
    last: 'said: It opens at eight.',
  });
});

test('it keeps long messages in the transcript without rebuilding when another message is forgotten', async () => {
  const ctx = await setupTest();

  const long = 'a row of beans, '.repeat(5500);

  ctx.script({ text: 'Noted.' }, { text: 'Noted too.' }, { text: 'Done.' });

  await ctx.say(`Plant these: ${long}`);
  await ctx.settle();

  const secret = await ctx.say('My locker code is QX7ZK.');

  await ctx.settle();
  await ctx.forget(secret);
  await ctx.say('Carry on.');
  await ctx.settle();

  const records = await ctx.readRecords();

  expect(records.some((record) => record.kind === 'renewed')).toBe(false);

  expect(ctx.requests[2]?.messages[0]).toStrictEqual({
    role: 'user',
    text: expect.stringContaining(`Plant these: ${long}`),
  });
});

test('it carries every message of the open turn whole into a rebuilt transcript, past the budget for recent messages', async () => {
  const ctx = await setupTest();

  const long = `Plant these: ${'a row of beans, '.repeat(9000)}the end.`;

  ctx.script({ fail: { error: 'overflow', detail: 'prompt is too long' } }, { text: 'Planted.' });

  await ctx.say(long);
  await ctx.settle();

  expect(ctx.requests[1]?.messages).toStrictEqual([
    { role: 'user', text: expect.stringContaining(long) },
  ]);
});

test.each([
  { title: 'that is there for good', threadID: 'bed' },
  { title: 'with a run', threadID: 'prices' },
])(
  'it fails the turn of a thread $title when the rebuilt transcript is refused for its size too, and answers the next message',
  async (row) => {
    const ctx = await setupTest();

    await ctx.plant('prices');

    ctx.script(
      { fail: { error: 'overflow', detail: 'prompt is too long' } },
      { fail: { error: 'overflow', detail: 'prompt is too long' } },
    );

    await ctx.sayTo(row.threadID, 'Hi.');
    await ctx.settle();

    const refused = await ctx.readPurposes(row.threadID);

    ctx.script({ text: 'Hello again.' });

    await ctx.sayTo(row.threadID, 'Still there?');
    await ctx.settle();

    const log = await ctx.readLog();

    expect({ refused, log }).toStrictEqual({
      refused: ['turn', 'turn'],
      log: [
        "turn failed: The newest message or tool result is larger than the model's context window, which is 200000 tokens. Choose a model with a larger window.",
        'said: Hello again.',
        'turn finished',
      ],
    });
  },
);

test.each([
  { title: 'gave the thread a model with a larger window', isSet: true, contextWindow: 1_000_000 },
  { title: 'took the model from the thread', isSet: false, contextWindow: 50_000 },
])(
  'it names the window that the refused request had when the owner $title while it ran',
  async (row) => {
    const ctx = await setupTest({ contextWindow: 50_000 });

    ctx.script({ fail: { error: 'overflow', detail: 'prompt is too long' } });

    const refused = ctx.scriptHeld({ fail: { error: 'overflow', detail: 'prompt is too long' } });

    await ctx.say('Hi.');

    await refused.entered;

    ctx.model.isSet = row.isSet;
    ctx.model.contextWindow = row.contextWindow;

    refused.release();

    await ctx.settle();

    const log = await ctx.readLog();

    expect(log).toStrictEqual([
      "turn failed: The newest message or tool result is larger than the model's context window, which is 50000 tokens. Choose a model with a larger window.",
    ]);
  },
);

test.each<{ title: string; failure: ScriptedReply }>([
  { title: 'a server error', failure: { fail: { error: 'server_error', detail: 'down' } } },
  { title: 'an answer with no summary', failure: { text: '' } },
  {
    title: 'an invalid request',
    failure: { fail: { error: 'invalid_request', detail: 'bad' } },
  },
  {
    title: 'a refusal for its size',
    failure: { fail: { error: 'overflow', detail: 'prompt is too long' } },
  },
])(
  'it answers on the transcript it has when the compaction at the threshold ends with $title, and compacts again in the next turn',
  async (row) => {
    const usage = { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 };

    const ctx = await setupTest({ contextWindow: 1000 });

    ctx.script(
      { text: 'Hello.', usage },
      row.failure,
      { text: 'Green tea.', usage },
      { text: 'Robin likes green tea.' },
      { text: 'Goodbye.' },
    );

    await ctx.say('Hi.');
    await ctx.settle();
    await ctx.say('Which tea?');
    await ctx.settle();
    await ctx.say('Bye.');
    await ctx.settle();

    const purposes = await ctx.readPurposes();
    const log = await ctx.readLog();

    expect({
      purposes,
      said: log.filter((line) => line.startsWith('said')),
    }).toStrictEqual({
      purposes: ['turn', 'compaction', 'turn', 'compaction', 'turn'],
      said: ['said: Hello.', 'said: Green tea.', 'said: Goodbye.'],
    });
  },
);

test.each<{ title: string; last: ScriptedReply; line: string }>([
  { title: 'answers', last: { text: 'Green tea.' }, line: 'turn finished' },
  {
    title: 'says the transcript is too large',
    last: { fail: { error: 'overflow', detail: 'prompt is too long' } },
    line: "turn failed: The newest message or tool result is larger than the model's context window, which is 200000 tokens. Choose a model with a larger window.",
  },
])(
  'it rebuilds once and $title when the compaction at the threshold fails and the turn is then refused for its size',
  async (row) => {
    const ctx = await setupTest();

    ctx.script(
      {
        text: 'Hello.',
        usage: { inputTokens: 170_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
      },
      { fail: { error: 'server_error', detail: 'down' } },
      { fail: { error: 'overflow', detail: 'prompt is too long' } },
      row.last,
    );

    await ctx.say('Hi.');
    await ctx.settle();
    await ctx.say('Which tea?');
    await ctx.settle();

    const purposes = await ctx.readPurposes();
    const renewals = await ctx.readRenewals();
    const log = await ctx.readLog();

    expect({ purposes, renewals, last: log.at(-1) }).toStrictEqual({
      purposes: ['turn', 'compaction', 'turn', 'turn'],
      renewals: ['overflow'],
      last: row.line,
    });
  },
);

test('it stops a thread that rebuilds again and again at an interrupt between two rebuilds', async () => {
  const ctx = await setupTest({ tools: [buildNoteTool()] });

  const call: ScriptedReply = {
    toolUses: [{ name: 'notes_write', input: { text: 'price list' } }],
  };

  const refusal: ScriptedReply = { fail: { error: 'overflow', detail: 'prompt is too long' } };

  ctx.script(call, refusal, call, refusal);

  const held = ctx.scriptHeld(call);

  await ctx.say('Read the price list.');

  await held.entered;

  await ctx.interrupt();
  await ctx.settle();

  const renewals = await ctx.readRenewals();
  const log = await ctx.readLog();

  expect({ sent: ctx.requests.length, renewals, log }).toStrictEqual({
    sent: 5,
    renewals: ['overflow', 'overflow'],
    log: ['turn interrupted'],
  });
});

test.each<{
  title: string;
  threadID: string;
  replies: readonly ScriptedReply[];
  failure: TurnFailure;
}>([
  {
    title: 'the refused request with its error, on a thread that is there for good',
    threadID: 'bed',
    replies: [{ fail: { error: 'invalid_request', detail: 'max_tokens is too large' } }],
    failure: {
      text: 'nixie could not answer: the model provider refused the request (invalid_request). Write again to retry.',
      lastError: 'max_tokens is too large',
    },
  },
  {
    title: 'the refused request, on a thread with a run',
    threadID: 'prices',
    replies: [{ fail: { error: 'invalid_request', detail: 'max_tokens is too large' } }],
    failure: {
      text: 'nixie could not answer: the model provider refused the request (invalid_request).',
      lastError: 'max_tokens is too large',
    },
  },
  {
    title: 'the request that nixie may not send and how to get past it',
    threadID: 'bed',
    replies: [{ fail: { error: 'not_allowed', detail: 'the address is in a denied range' } }],
    failure: {
      text: "nixie could not answer: it may not contact the model. Check the model's address and what nixie's network settings allow, then write again.",
      lastError: 'the address is in a denied range',
    },
  },
  {
    title: 'the refused account and how to get past it',
    threadID: 'bed',
    replies: [{ fail: { error: 'billing', detail: 'the card is out of credit' } }],
    failure: {
      text: 'nixie could not answer: the model provider refused the request for the account (billing, quota or account limits). Check the provider account, then write again.',
      lastError: 'the card is out of credit',
    },
  },
  {
    title: 'the missing model and how to get past it',
    threadID: 'bed',
    replies: [{ fail: { error: 'model_not_found', detail: 'no model is named fern' } }],
    failure: {
      text: 'nixie could not answer: the model provider has no such model. Check the configured model, then write again.',
      lastError: 'no model is named fern',
    },
  },
  {
    title: 'the newest of several errors, on a thread with a run',
    threadID: 'prices',
    replies: [
      { fail: { error: 'rate_limit', detail: 'the stall is full' } },
      { fail: { error: 'overloaded', detail: 'the queue is long' } },
      { fail: { error: 'server_error', detail: 'the oven is cold' } },
    ],
    failure: {
      text: 'nixie could not answer: the model did not answer 3 requests in a row.',
      lastError: 'the oven is cold',
    },
  },
  {
    title: 'the memory limit once, when the sandbox was killed for memory',
    threadID: 'bed',
    replies: Array.from({ length: 3 }, (): ScriptedReply => ({
      fail: {
        error: 'out_of_memory',
        detail: 'the guest ran out of memory in its 512 MiB sandbox',
      },
    })),
    failure: {
      text: 'nixie could not answer: the guest ran out of memory in its 512 MiB sandbox. Write again to retry.',
      lastError: null,
    },
  },
  {
    title: "how many requests went unanswered, when a sandbox's own error quotes the memory limit",
    threadID: 'bed',
    replies: Array.from({ length: 3 }, (): ScriptedReply => ({
      fail: {
        error: 'sandbox',
        detail: 'no guest started: the guest ran out of memory in its 512 MiB sandbox',
      },
    })),
    failure: {
      text: 'nixie could not answer: the model did not answer 3 requests in a row. Write again to retry.',
      lastError: 'no guest started: the guest ran out of memory in its 512 MiB sandbox',
    },
  },
])('it tells the feature why a turn failed: $title', async (row) => {
  const ctx = await setupTest();

  await ctx.plant('prices');

  ctx.script(...row.replies);

  await ctx.sayTo(row.threadID, 'Read the price list.');
  await ctx.settle();

  ctx.clock.advance(30_000);

  await ctx.settle();

  ctx.clock.advance(60_000);

  await ctx.settle();

  expect(ctx.turnEnds.map((end) => ({ outcome: end.outcome, failure: end.failure }))).toStrictEqual(
    [{ outcome: 'failed', failure: row.failure }],
  );
});

test('it tells the feature of no error before the last answer when restarts cut each request after it', async () => {
  const ctx = await setupTest({ tools: [buildNoteTool()] });

  await ctx.plant('prices');

  const cut: ScriptedReply = { text: 'Never sent.', gate: new Promise(() => {}) };

  ctx.script(
    { fail: { error: 'overloaded', detail: 'the queue was full' } },
    { toolUses: [{ name: 'notes_write', input: { text: 'price list' } }] },
    cut,
    cut,
    cut,
    cut,
  );

  await ctx.sayTo('prices', 'Read the price list.');
  await ctx.settle();

  ctx.clock.advance(30_000);

  await ctx.settle();
  await ctx.restart();
  await ctx.restart();
  await ctx.restart();
  await ctx.restart();

  expect(ctx.turnEnds.map((end) => ({ outcome: end.outcome, failure: end.failure }))).toStrictEqual(
    [
      {
        outcome: 'failed',
        failure: {
          text: 'nixie could not answer: the model did not answer 3 requests in a row.',
          lastError: null,
        },
      },
    ],
  );
});

test('it sends nothing, stores no request and waits for you when the frame passes the bytes the guest reads in one frame', async () => {
  const scripted = buildScriptedProvider([{ text: 'Bed 3 holds kale.' }]);

  const ctx = await setupTest({ provider: { ...scripted.provider, maxRequestBytes: 6000 } });

  await ctx.say('What grows in bed 3? '.repeat(300));
  await ctx.settle();

  ctx.clock.advance(300_000);

  await ctx.settle();

  const purposes = await ctx.readPurposes();

  expect({
    sent: scripted.requests.length,
    purposes,
    ends: ctx.turnEnds.map((end) => ({ outcome: end.outcome, failure: end.failure })),
  }).toStrictEqual({
    sent: 0,
    purposes: [],
    ends: [
      {
        outcome: 'failed',
        failure: {
          text: expect.stringMatching(
            /^This request holds \d+ bytes, more than the 6000 bytes that nixie sends a model at once, so nixie did not send it\. Start fresh with a shorter message\.$/u,
          ),
          lastError: null,
        },
      },
    ],
  });
});

test('it fails the turn once when the request for a summary is too large', async () => {
  const usage = { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 };
  const scripted = buildScriptedProvider([{ text: 'Bed 3 holds kale.', usage }]);

  const ctx = await setupTest({
    contextWindow: 1000,
    provider: { ...scripted.provider, maxRequestBytes: 6000 },
  });

  await ctx.say('What grows in bed 3? '.repeat(225));
  await ctx.settle();
  await ctx.say('And in bed 4?');
  await ctx.settle();

  const purposes = await ctx.readPurposes();

  expect({
    purposes,
    ends: ctx.turnEnds.map((end) => end.outcome),
    warnings: ctx.warnings,
  }).toStrictEqual({
    purposes: ['turn'],
    ends: ['finished', 'failed'],
    warnings: [
      {
        event: 'agent.summary_failed',
        fields: {
          feature: 'agent',
          threadID: 'bed',
          turnID: expect.any(String),
          error: 'request-too-large',
          bytes: expect.any(Number),
          limitBytes: 6000,
        },
      },
    ],
  });
});

test('it stores the inbox once when a step that the guest failed runs again', async () => {
  const ctx = await setupTest();

  ctx.script({ fail: { error: 'sandbox', detail: 'it broke' } }, { text: 'Bed 3 holds kale.' });

  await ctx.say('What grows in bed 3?');
  await ctx.settle();

  ctx.clock.advance(60_000);

  await ctx.settle();

  const records = await ctx.readRecords();

  expect({
    inputs: records.filter((record) => record.kind === 'input').length,
    asked: ctx.requests.map((request) => request.messages.length),
    ends: ctx.turnEnds.map((end) => end.outcome),
  }).toStrictEqual({ inputs: 1, asked: [1, 1], ends: ['finished'] });
});

test('it hands the feature what a failed request used and which model it went to', async () => {
  const ctx = await setupTest();

  const usage = { inputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 7 };

  ctx.script(
    { usage, fail: { error: 'server_error', detail: 'down' } },
    { fail: { error: 'invalid_request', detail: 'bad' } },
  );

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.clock.advance(30_000);

  await ctx.settle();

  expect(ctx.requestEnds.map((end) => [end.error, end.usage, end.sentTo])).toStrictEqual([
    ['server_error', usage, { provider: 'greenhouse', model: 'greenhouse-1' }],
    ['invalid_request', null, { provider: 'greenhouse', model: 'greenhouse-1' }],
  ]);
});

test('it hands the feature what an interrupted request used, which model it went to and when it began', async () => {
  const entered = Promise.withResolvers<void>();
  const usage = { inputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 7 };

  const provider: ModelProvider = {
    stream: (_request, signal) =>
      new ReadableStream<ModelEvent>({
        start: (controller) => {
          signal.addEventListener('abort', () => {
            controller.enqueue({
              kind: 'failed',
              error: 'unknown',
              detail: 'the request was stopped',
              usage,
            });

            controller.close();
          });

          entered.resolve();
        },
      }),
  };

  const ctx = await setupTest({ provider });

  await ctx.say('Hi.');

  await entered.promise;

  const startedAtMs = ctx.clock.now();

  ctx.clock.advance(5000);

  await ctx.interrupt();
  await ctx.settle();

  const outcomes = await ctx.readRequestOutcomes();

  expect({ ends: ctx.requestEnds, outcomes }).toStrictEqual({
    ends: [
      {
        threadID: 'bed',
        run: null,
        turnID: expect.any(String),
        requestID: expect.any(String),
        startedAtMs,
        purpose: 'turn',
        sentTo: { provider: 'greenhouse', model: 'greenhouse-1' },
        startedSeq: expect.any(Number),
        error: null,
        cutBy: 'user',
        usage,
        isFree: false,
      },
    ],
    outcomes: ['interrupted'],
  });
});

test('it ends a request that a restart cut, tells the feature when it began, and answers once', async () => {
  const ctx = await setupTest({
    readContext: () => [() => Promise.resolve([{ title: 'Memory', text: 'Robin likes plums.' }])],
  });

  const cut = ctx.scriptHeld({ text: 'Half an answer' });

  ctx.script({ text: 'The whole answer.' });

  await ctx.say('Hi.');

  await cut.entered;

  const startedAtMs = ctx.clock.now();

  ctx.clock.advance(60_000);

  await ctx.crashNow();

  const log = await ctx.readLog();
  const outcomes = await ctx.readRequestOutcomes();

  const words = [
    { role: 'user' as const, text: expect.stringContaining('Robin likes plums.') },
    { role: 'user' as const, text: expect.stringContaining('Hi.') },
  ];

  expect({
    ends: ctx.requestEnds.map((end) => [end.cutBy, end.startedAtMs]),
    outcomes,
    sent: ctx.requests.map((request) => request.messages),
    log,
  }).toStrictEqual({
    ends: [
      ['restart', startedAtMs],
      [undefined, startedAtMs + 60_000],
    ],
    outcomes: ['interrupted'],
    sent: [words, words],
    log: ['said: The whole answer.', 'turn finished'],
  });
});

test.each([
  {
    title: 'a provider error',
    reply: { fail: { error: 'server_error' as const, detail: 'private detail' } },
    reason: { error: 'server_error' },
  },
  {
    title: 'a refusal',
    reply: { stop: 'refusal' as const },
    reason: { error: 'unknown', stop: 'refusal', hasCalls: false },
  },
])('it logs the failed summary without message text after $title', async (row) => {
  const ctx = await setupTest({ contextWindow: 1000 });

  const usage = { inputTokens: 30, cacheReadTokens: 850, cacheWriteTokens: 15, outputTokens: 8 };

  ctx.script({ text: 'Clay.', usage }, { ...row.reply, usage }, { text: 'Add compost.' });

  await ctx.say('Which soil?');
  await ctx.settle();
  await ctx.say('How can I improve it?');
  await ctx.settle();

  expect(ctx.warnings).toStrictEqual([
    {
      event: 'agent.summary_failed',
      fields: {
        feature: 'agent',
        threadID: 'bed',
        requestID: expect.any(String),
        model: 'greenhouse-1',
        provider: 'greenhouse',
        ...row.reason,
        ...usage,
      },
    },
  ]);
});

test('it runs tools for a summary and gives their results to the model before taking new input', async () => {
  const ctx = await setupTest({ contextWindow: 1000, tools: [buildNoteTool()] });

  const usage = { inputTokens: 850, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 21 };

  ctx.script(
    { text: 'March.', usage },
    {
      text: 'Saving the month.',
      toolUses: [{ name: 'notes_write', input: { text: 'March' } }],
      usage: { ...usage, inputTokens: 700 },
    },
    {
      stop: 'end',
      text: 'One more note.',
      toolUses: [{ name: 'notes_write', input: { text: 'April' } }],
    },
    { text: 'Both dates saved.' },
    { text: 'Use trays.' },
  );

  await ctx.say('When should I sow?');
  await ctx.settle();
  await ctx.say('What containers?');
  await ctx.settle();

  const [, first, second, third, next] = ctx.requests;

  const log = await ctx.readLog();

  expect({
    purposes: await ctx.readPurposes(),
    failures: await ctx.readRequestOutcomes(),
    calls: ctx.uses.map((use) => use.input),
    continued: second?.messages,
    result: third?.messages.at(-1),
    summary: next?.messages.some(
      (message) => message.role === 'user' && message.text.includes('Both dates saved.'),
    ),
    input: next?.messages.at(-1),
    said: log.filter((line) => line.startsWith('said')),
    warnings: ctx.warnings,
  }).toStrictEqual({
    purposes: ['turn', 'compaction', 'compaction', 'compaction', 'turn'],
    failures: [],
    calls: [{ text: 'March' }, { text: 'April' }],
    continued: [
      ...(first?.messages ?? []),
      expect.objectContaining({ role: 'assistant' }),
      expect.objectContaining({ role: 'result', text: expect.stringContaining('March') }),
    ],
    result: expect.objectContaining({ role: 'result', text: expect.stringContaining('April') }),
    summary: true,
    input: expect.objectContaining({
      role: 'user',
      text: expect.stringContaining('What containers?'),
    }),
    said: ['said: March.', 'said: Use trays.'],
    warnings: [],
  });
});

test('it shows a summary call before the pending question when the next summary request fails', async () => {
  const ctx = await setupTest({ contextWindow: 1000, tools: [buildNoteTool()] });

  const usage = { inputTokens: 860, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 9 };

  ctx.script(
    { text: 'The bulbs are dry.', usage },
    { toolUses: [{ name: 'notes_write', input: {} }] },
    { fail: { error: 'server_error', detail: 'Unavailable' } },
    { text: 'Use peat.' },
  );

  await ctx.say('How are the bulbs?');
  await ctx.settle();
  await ctx.say('How should I store them?');
  await ctx.settle();

  expect(ctx.requests.at(-1)?.messages.slice(-2)).toStrictEqual([
    expect.objectContaining({ role: 'result', name: 'notes_write' }),
    expect.objectContaining({
      role: 'user',
      text: expect.stringContaining('How should I store them?'),
    }),
  ]);
});

test('it gives summary tools only the items shown before the pending input', async () => {
  const ctx = await setupTest({ contextWindow: 1000, tools: [buildNoteTool()] });

  const usage = { inputTokens: 860, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 9 };

  ctx.script(
    { text: 'The pot is ready.', usage },
    { toolUses: [{ name: 'notes_write', input: {} }] },
    { text: 'Ready to plant.' },
    { text: 'Use a stake.' },
  );

  ctx.hooks.shownItems = ['skills:pots@1'];

  await ctx.tell('Prepare a pot.');
  await ctx.settle();

  ctx.hooks.shownItems = ['skills:staking@1'];

  await ctx.tell('The stem is tall.');
  await ctx.settle();

  expect(ctx.uses.map((use) => use.seenItems)).toStrictEqual([['skills:pots@1']]);
});

test('it gives the model the silent end result and continues summarizing before answering', async () => {
  const ctx = await setupTest({ contextWindow: 1000 });

  const usage = { inputTokens: 850, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 21 };

  ctx.script(
    { text: 'Damp soil.', usage },
    { toolUses: [{ name: 'turn_end_silently', input: {} }] },
    { text: 'The soil is damp.' },
    { text: 'Wait a day.' },
  );

  await ctx.say('How is the soil?');
  await ctx.settle();
  await ctx.say('Water now?');
  await ctx.settle();

  expect({
    purposes: await ctx.readPurposes(),
    result: ctx.requests[2]?.messages.at(-1),
    failures: await ctx.readRequestOutcomes(),
  }).toStrictEqual({
    purposes: ['turn', 'compaction', 'compaction', 'turn'],
    result: expect.objectContaining({ role: 'result', name: 'turn_end_silently', isError: true }),
    failures: [],
  });
});

test('it resumes on recent messages and explains a refused summary', async () => {
  const ctx = await setupTest({
    contextWindow: 1000,
    loop: { compactionFailureLimit: 1 },
    tools: [buildNoteTool()],
  });

  ctx.script(
    {
      text: 'Plant in March.',
      usage: { inputTokens: 900, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
    { stop: 'refusal' },
    { text: 'Try April.' },
  );

  await ctx.say('When should I sow?');
  await ctx.settle();
  await ctx.say('And outdoors?');
  await ctx.settle();

  const renewals = await ctx.readRenewals();
  const log = await ctx.readLog();

  const retried = ctx.requests.at(-1);
  const status = retried?.messages[0];
  const input = retried?.messages.at(-1);

  expect({
    renewals,
    uses: ctx.uses,
    status: status?.role === 'user' && status.text,
    input: input?.role === 'user' && input.text,
    end: log.at(-1),
  }).toStrictEqual({
    renewals: ['compaction-failed'],
    uses: [],
    status: expect.stringContaining('The model refused'),
    input: expect.stringContaining('And outdoors?'),
    end: 'turn finished',
  });
});

test('it rebuilds once for an empty capped answer, then reports a second cut', async () => {
  const ctx = await setupTest();

  ctx.script({ stop: 'output_cap', text: '' }, { stop: 'output_cap', text: '' });

  await ctx.say('Where are the bulbs?');
  await ctx.settle();

  const renewals = await ctx.readRenewals();
  const purposes = await ctx.readPurposes();
  const log = await ctx.readLog();

  expect({ renewals, purposes, log }).toStrictEqual({
    renewals: ['output-cap'],
    purposes: ['turn', 'turn'],
    log: [expect.stringContaining('The model reached its output limit')],
  });
});

test('it keeps the tools and measured transcript for a summary before adding the new input', async () => {
  const ctx = await setupTest({ contextWindow: 1000 });

  const usage = { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 };

  ctx.script({ text: 'Six bulbs.', usage }, { text: 'Six planted.' }, { text: 'Water daily.' });

  await ctx.say('How many bulbs?');
  await ctx.settle();
  await ctx.say('How often should I water?');
  await ctx.settle();

  const [previous, summary, next] = ctx.requests;
  const measured = summary?.messages.find((message) => message.role === 'assistant');

  expect({
    tools: summary?.tools,
    changesToolChoice: summary !== undefined && 'toolChoice' in summary,
    tokens: measured?.contextTokens,
    inputs: [summary, next].map(
      (request) =>
        request?.messages.filter(
          (message) =>
            message.role === 'user' && message.text.includes('How often should I water?'),
        ).length,
    ),
  }).toStrictEqual({
    tools: previous?.tools,
    changesToolChoice: false,
    tokens: 890,
    inputs: [0, 1],
  });
});

test('it carries the previous summary into the next compaction', async () => {
  const usage = { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 };

  const ctx = await setupTest({ contextWindow: 1000 });

  ctx.script(
    { text: 'Lunch is at noon.', usage },
    { text: 'First summary: lunch is at noon.' },
    { text: 'The library closes at six.', usage },
    { text: 'Second summary.' },
    { text: 'Noted.' },
  );

  await ctx.say('When is lunch?');
  await ctx.settle();
  await ctx.say('When does the library close?');
  await ctx.settle();
  await ctx.say('Thanks.');
  await ctx.settle();

  expect(ctx.requests[3]?.messages[0]).toStrictEqual({
    role: 'user',
    text: expect.stringContaining('First summary: lunch is at noon.'),
  });
});

test('it answers one thread while another holds its own request open', async () => {
  const ctx = await setupTest({ slots: 2 });

  await ctx.plant('prices');

  const held = ctx.scriptHeld({ text: 'Eggs are up.' });

  ctx.script({ text: 'Hello.' });

  await ctx.sayTo('prices', 'Read the price list.');

  await held.entered;

  await ctx.say('Hi.');
  await ctx.settle();

  const during = await ctx.readLog();

  held.release();

  await ctx.settle();

  const after = await ctx.readLog();

  expect({ during, after: after.slice(during.length) }).toStrictEqual({
    during: ['said: Hello.', 'turn finished'],
    after: ['said: Eggs are up.', 'turn finished'],
  });
});

test('it offers each thread the tools its surface gives it, and the silent end', async () => {
  const ctx = await setupTest({
    tools: [{ ...buildNoteTool(), offers: (step) => step.thread.id === 'plants' }],
  });

  await ctx.plant('plants');

  ctx.script({ text: 'Done.' }, { text: 'Hello.' });

  await ctx.sayTo('plants', 'Water the plants.');
  await ctx.settle();
  await ctx.say('Hi.');
  await ctx.settle();

  expect(ctx.requests.map((request) => request.tools.map((tool) => tool.name))).toStrictEqual([
    ['garden_dig', 'notes_write', 'turn_end_silently'],
    ['garden_dig', 'turn_end_silently'],
  ]);
});

test("it opens a woken turn with the wake's words alone, and reads no context", async () => {
  const ctx = await setupTest({
    idleWake: { afterMs: 5000, renderText: formatClockText },
    readContext: () => [() => Promise.resolve([{ title: 'Memory', text: 'Robin likes plums.' }])],
  });

  ctx.script({ text: 'Hello.' }, { text: 'Morning.' });

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.clock.advance(5000);

  await ctx.settle();

  expect(ctx.requests[1]?.messages.slice(-2)).toStrictEqual([
    expect.objectContaining({ role: 'assistant' }),
    {
      role: 'user',
      text: expect.stringMatching(
        /^<system-message type="heartbeat" id="(?<id>[^"]+)" at="[^"]+, 00:00, UTC">\n5 seconds have passed\.\n<\/system-message id="\k<id>">$/u,
      ),
    },
  ]);
});

test('it adds nothing to the thread for woken turns the model ends silently, and keeps them in the stored transcript', async () => {
  const ctx = await setupTest({
    idleWake: { afterMs: 900_000, renderText: formatClockText },
  });

  ctx.script(
    { text: 'Hello.' },
    { toolUses: [{ name: 'turn_end_silently', input: {} }] },
    { toolUses: [{ name: 'turn_end_silently', input: {} }] },
  );

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.clock.advance(920_000);

  await ctx.settle();

  ctx.clock.advance(920_000);

  await ctx.settle();

  const log = await ctx.readLog();
  const kinds = await ctx.readRecordKinds();

  expect({
    log,
    requests: ctx.requests.length,
    second: ctx.requests[2]?.messages.map((message) => message.role),
    kinds: kinds.slice(-7),
  }).toStrictEqual({
    log: ['said: Hello.', 'turn finished', 'turn finished', 'turn finished'],
    requests: 3,
    second: ['user', 'assistant', 'user'],
    kinds: [
      'wake',
      'input',
      'request-started',
      'message',
      'tool-use-input',
      'tool-use-ended',
      'turn-ended',
    ],
  });
});

test("it ends a turn silently that only a feature's message opened, on a thread that no clock wakes", async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'turn_end_silently', input: {} }] });

  await ctx.tell('The frost has gone.');
  await ctx.settle();

  const log = await ctx.readLog();

  expect({ log, requests: ctx.requests.length }).toStrictEqual({
    log: ['turn finished'],
    requests: 1,
  });
});

test('it ends a turn silently after a message from the owner and keeps their message for the next turn', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'turn_end_silently', input: {} }] }, { text: 'Here.' });

  await ctx.say('Ring the bell.');
  await ctx.settle();
  await ctx.say('Did you hear it?');
  await ctx.settle();

  expect({
    log: await ctx.readLog(),
    requests: ctx.requests.length,
    next: ctx.requests[1]?.messages,
  }).toStrictEqual({
    log: ['turn finished', 'said: Here.', 'turn finished'],
    requests: 2,
    next: expect.arrayContaining([
      { role: 'user', text: expect.stringContaining('Ring the bell.') },
      { role: 'user', text: expect.stringContaining('Did you hear it?') },
    ]),
  });
});

test('it keeps a summary made in a woken turn that ends silently, and sends the next turn the same conversation', async () => {
  const ctx = await setupTest({
    idleWake: { afterMs: 900_000, renderText: formatClockText },
  });

  ctx.script(
    {
      text: 'Pancakes it is.',
      usage: { inputTokens: 170_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    },
    { text: 'We settled on pancakes for Sunday.' },
    { toolUses: [{ name: 'turn_end_silently', input: {} }] },
    { text: 'Maple syrup, then.' },
  );

  await ctx.say('Pancakes for Sunday breakfast?');
  await ctx.settle();

  ctx.clock.advance(900_000);

  await ctx.settle();
  await ctx.say('Which syrup?');
  await ctx.settle();

  expect({
    requests: ctx.requests.length,
    heartbeat: ctx.requests[2]?.messages.at(-1),
    summary: ctx.requests[3]?.messages[0],
    isSameSummary: ctx.requests[3]?.cacheKey === ctx.requests[2]?.cacheKey,
  }).toStrictEqual({
    requests: 4,
    heartbeat: {
      role: 'user',
      text: expect.stringMatching(
        /^<system-message type="heartbeat" id="(?<id>[^"]+)" at="[^"]+, 00:15, UTC">\n15 minutes have passed\.\n<\/system-message id="\k<id>">$/u,
      ),
    },
    summary: { role: 'user', text: expect.stringContaining('We settled on pancakes for Sunday.') },
    isSameSummary: true,
  });
});

test('it counts the idle wait again from the end of a later turn', async () => {
  const ctx = await setupTest({
    idleWake: { afterMs: 900_000, renderText: formatClockText },
  });

  ctx.script({ text: 'Hello.' }, { text: 'Yes, tea.' }, { text: 'Still here.' });

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.clock.advance(600_000);

  await ctx.say('Tea later?');
  await ctx.settle();

  ctx.clock.advance(899_999);

  await ctx.settle();

  const before = ctx.requests.length;

  ctx.clock.advance(1);

  await ctx.settle();

  expect({ before, woke: ctx.requests[2]?.messages.at(-1) }).toStrictEqual({
    before: 2,
    woke: {
      role: 'user',
      text: expect.stringMatching(
        /^<system-message type="heartbeat" id="(?<id>[^"]+)" at="[^"]+, 00:25, UTC">\n15 minutes have passed\.\n<\/system-message id="\k<id>">$/u,
      ),
    },
  });
});

test('it tells the feature once when a woken turn fails, and wakes again only after the owner writes', async () => {
  const ctx = await setupTest({
    idleWake: { afterMs: 900_000, renderText: formatClockText },
  });

  ctx.script({ text: 'Hello.' }, { fail: { error: 'invalid_request', detail: 'bad' } });

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.clock.advance(900_000);

  await ctx.settle();

  const failedAfter = ctx.requests.length;

  ctx.clock.advance(1_800_000);

  await ctx.settle();

  const afterQuiet = ctx.requests.length;

  ctx.script({ text: 'Back again.' }, { text: 'Morning.' });

  await ctx.say('Still there?');
  await ctx.settle();

  ctx.clock.advance(900_000);

  await ctx.settle();

  const log = await ctx.readLog();

  expect({
    failedAfter,
    afterQuiet,
    woke: ctx.requests.at(-1)?.messages.at(-1),
    log,
  }).toStrictEqual({
    failedAfter: 2,
    afterQuiet: 2,
    woke: {
      role: 'user',
      text: expect.stringMatching(
        /^<system-message type="heartbeat" id="(?<id>[^"]+)" at="[^"]+, 01:00, UTC">\n15 minutes have passed\.\n<\/system-message id="\k<id>">$/u,
      ),
    },
    log: [
      'said: Hello.',
      'turn finished',
      expect.stringContaining('turn failed: nixie could not answer'),
      'said: Back again.',
      'turn finished',
      'said: Morning.',
      'turn finished',
    ],
  });
});

test("it shows a tool use's words in the owner's transcript even after the owner forgets what the result came from", async () => {
  const sources: { type: string; id: string }[] = [];

  const ctx = await setupTest({
    tools: [
      {
        ...buildNoteTool(),
        answer: () => ({
          kind: 'done',
          text: 'Saved note n1: the diary key is in the boot.',
          isError: false,
          sources,
        }),
      },
    ],
  });

  const said = await ctx.say('The diary key is in the boot.', false);

  sources.push({ type: 'threads.message', id: said });

  ctx.script(
    { toolUses: [{ name: 'notes_write', input: { text: 'the diary key is in the boot' } }] },
    { text: 'Kept.' },
  );

  await ctx.say('Keep a note.');
  await ctx.settle();

  const before = await ctx.readTranscript();

  await ctx.forget(said);

  const after = await ctx.readTranscript();

  expect(
    [before, after].map((transcript) =>
      transcript
        .filter((entry) => entry.text?.includes('diary key') === true)
        .map((entry) => entry.kind),
    ),
  ).toStrictEqual([
    ['input', 'tool-use-input', 'tool-use-ended'],
    ['input', 'tool-use-input', 'tool-use-ended'],
  ]);
});

test('it withholds shown items between calls in one reply', async () => {
  const ctx = await setupTest({
    tools: [
      {
        name: 'skills_read',
        description: 'Reads a skill.',
        inputSchema: { type: 'object' },
        answer: () => ({
          kind: 'done',
          text: 'Water the ferns weekly.',
          isError: false,
          sources: [{ type: 'skills.skill', id: 'ferns' }],
          shownItems: ['skills:ferns@3'],
        }),
      },
    ],
  });

  ctx.script(
    {
      toolUses: [
        { name: 'skills_read', input: {} },
        { name: 'skills_read', input: {} },
      ],
    },
    { text: 'Weekly.' },
  );

  await ctx.say('How do I keep ferns?');
  await ctx.settle();

  expect(ctx.uses.map((use) => use.seenItems)).toStrictEqual([[], []]);
});

test('it hands each tool use the shown items of the results the model holds, after a restart too', async () => {
  const ctx = await setupTest({
    tools: [
      {
        name: 'skills_read',
        description: 'Reads a skill.',
        inputSchema: { type: 'object' },
        answer: (use) => {
          const path = z.object({ path: z.string().optional() }).parse(use.input).path;

          return {
            kind: 'done',
            text: path === undefined ? 'Water the ferns weekly.' : 'Ferns like shade.',
            isError: false,
            sources: [{ type: 'skills.skill', id: 'ferns' }],
            ...(path === undefined ? { shownItems: ['skills:ferns@3'] } : {}),
          };
        },
      },
    ],
  });

  ctx.script(
    { toolUses: [{ name: 'skills_read', input: { path: 'notes.md' } }] },
    { toolUses: [{ name: 'skills_read', input: {} }] },
    { text: 'Weekly.' },
    { toolUses: [{ name: 'skills_read', input: {} }] },
    { text: 'Still weekly.' },
  );

  await ctx.say('How do I keep ferns?');
  await ctx.settle();
  await ctx.restart();
  await ctx.say('And again?');
  await ctx.settle();

  expect(ctx.uses.map((use) => use.seenItems)).toStrictEqual([[], [], ['skills:ferns@3']]);
});

test('it keeps an earlier tool result and its shown items when the source goes', async () => {
  const ctx = await setupTest({
    tools: [
      {
        name: 'messages_find',
        description: 'Finds a message.',
        inputSchema: { type: 'object' },
        answer: (use) => ({
          kind: 'done',
          text: 'Found: the boiler code is 2231.',
          isError: false,
          sources: [
            { type: 'threads.message', id: z.object({ id: z.string() }).parse(use.input).id },
          ],
          shownItems: ['garden:found@1'],
        }),
      },
    ],
  });

  const code = await ctx.say('The boiler code is 2231.', false);

  ctx.script(
    { toolUses: [{ name: 'messages_find', input: { id: code } }] },
    { text: 'Found it.' },
    { toolUses: [{ name: 'messages_find', input: { id: code } }] },
    { text: 'Again.' },
  );

  await ctx.say('Find it.');
  await ctx.settle();
  await ctx.forget(code);

  const records = await ctx.readRecords();

  await ctx.say('Find it again.');
  await ctx.settle();

  expect({
    erased: records.filter((record) => record.erased).map((record) => record.kind),
    shownItems: ctx.uses.map((use) => use.seenItems),
  }).toStrictEqual({ erased: [], shownItems: [[], ['garden:found@1']] });
});

test('it ends a tool use as unknown when its result carries a shown item that could hold words', async () => {
  const ctx = await setupTest({
    tools: [
      {
        ...buildNoteTool(),
        answer: () => ({
          kind: 'done',
          text: 'Water the ferns weekly.',
          isError: false,
          sources: [],
          shownItems: ['skills:water the ferns@1'],
        }),
      },
    ],
  });

  ctx.script({ toolUses: [{ name: 'notes_write', input: {} }] }, { text: 'Done.' });

  await ctx.say('How do I keep ferns?');
  await ctx.settle();

  const records = await ctx.readRecords();

  expect({
    ended: records.flatMap((record) => (record.kind === 'tool-use-ended' ? [record.outcome] : [])),
    result: ctx.requests[1]?.messages.at(-1),
  }).toStrictEqual({
    ended: ['unknown'],
    result: expect.objectContaining({
      isError: true,
      text: expect.stringContaining('nixie could not keep its result'),
    }),
  });
});

test('it gives a tool use no shown items from results and messages that a compaction summarised away', async () => {
  const skill: ScriptedTool = {
    ...buildNoteTool(),
    answer: () => ({
      kind: 'done',
      text: 'Water the ferns weekly.',
      isError: false,
      sources: [{ type: 'skills.skill', id: 'ferns' }],
      shownItems: ['skills:ferns@3'],
    }),
  };

  const ctx = await setupTest({ contextWindow: 1000, tools: [skill] });

  ctx.hooks.shownItems = ['skills:beans@2'];

  ctx.script(
    { toolUses: [{ name: 'notes_write', input: {} }] },
    {
      text: 'Water them weekly.',
      usage: { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    },
    { text: 'Summary: ferns need weekly water.' },
    { toolUses: [{ name: 'notes_write', input: {} }] },
    { text: 'Still weekly.' },
  );

  await ctx.tell('Beans climb a trellis.');
  await ctx.settle();
  await ctx.say('And again?');
  await ctx.settle();

  expect({
    instruction: ctx.requests[2]?.messages.at(-1),
    shownItems: ctx.uses.map((use) => use.seenItems),
  }).toStrictEqual({
    instruction: { role: 'user', text: expect.stringContaining('type="compaction"') },
    shownItems: [['skills:beans@2'], []],
  });
});

test('it gives a tool use the well-formed shown items of a delivered message, and drops a malformed one', async () => {
  const ctx = await setupTest({ tools: [buildNoteTool()] });

  ctx.hooks.shownItems = ['skills:beans@2', 'skills:beans with spaces'];

  ctx.script(
    { toolUses: [{ name: 'notes_write', input: {} }] },
    { text: 'The beans can climb now.' },
  );

  await ctx.tell('Beans climb a trellis.');
  await ctx.settle();

  expect(ctx.uses.map((use) => use.seenItems)).toStrictEqual([['skills:beans@2']]);
});

test('it withdraws failed words and gives the retry its own message ID', async () => {
  const ctx = await setupTest();

  ctx.script(
    { text: 'Discarded.', fail: { error: 'server_error', detail: 'down' } },
    { text: 'Final.' },
  );

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.clock.advance(30_000);

  await ctx.settle();

  const deltas = ctx.updates.filter((update) => update.kind === 'text-delta');

  const log = await ctx.readLog();

  expect(deltas.map((delta) => delta.text)).toStrictEqual(['Discarded.', 'Final.']);
  expect(deltas[0]?.messageID).not.toBe(deltas[1]?.messageID);

  expect(ctx.updates.slice(0, 3).map((update) => update.kind)).toStrictEqual([
    'turn-started',
    'text-delta',
    'turn-started',
  ]);

  expect(log).toStrictEqual(['said: Final.', 'turn finished']);
});

test('it withdraws streamed words when the provider answers without text', async () => {
  const scripted = buildScriptedProvider([{ text: '' }]);

  const provider: ModelProvider = {
    async *stream(request, signal) {
      yield { kind: 'text-delta', text: 'Discarded.' };
      yield* scripted.provider.stream(request, signal);
    },
  };

  const ctx = await setupTest({ provider });

  await ctx.say('Hi.');
  await ctx.settle();

  expect(ctx.updates.map((update) => update.kind)).toStrictEqual([
    'turn-started',
    'text-delta',
    'turn-started',
    'turn-ended',
  ]);

  const log = await ctx.readLog();

  expect(log).toStrictEqual(['turn finished']);
});

test('it streams the answer and reports each turn and tool use as updates', async () => {
  const ctx = await setupTest({ tools: [buildNoteTool()] });

  ctx.script(
    { text: 'Saving it. ', toolUses: [{ name: 'notes_write', input: { text: 'rope' } }] },
    { text: 'Saved now.' },
  );

  await ctx.say('Note rope.');
  await ctx.settle();

  const turnID = expect.any(String);

  const records = await ctx.readRecords();

  const replies = records.flatMap((record) =>
    record.kind === 'message' ? [record.reply?.id] : [],
  );

  expect(replies).toStrictEqual([expect.any(String), expect.any(String)]);
  expect(replies[0]).not.toBe(replies[1]);

  expect(ctx.updates).toStrictEqual([
    { kind: 'turn-started', threadID: 'bed', turnID },
    { kind: 'text-delta', threadID: 'bed', turnID, messageID: replies[0] ?? '', text: 'Saving ' },
    { kind: 'text-delta', threadID: 'bed', turnID, messageID: replies[0] ?? '', text: 'it. ' },
    { kind: 'call', threadID: 'bed', turnID, name: 'notes_write' },
    { kind: 'call-ended', threadID: 'bed', turnID, name: 'notes_write', outcome: 'done' },
    { kind: 'text-delta', threadID: 'bed', turnID, messageID: replies[1] ?? '', text: 'Saved ' },
    { kind: 'text-delta', threadID: 'bed', turnID, messageID: replies[1] ?? '', text: 'now.' },
    { kind: 'turn-ended', threadID: 'bed', turnID, outcome: 'finished' },
  ]);
});

test("it opens the first request after an import with the imported summary, then the thread's recent messages", async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' }, { text: 'Two.' }, { text: 'Yes, at eight.' });

  const first = await ctx.say('When does the market open?');

  await ctx.settle();
  await ctx.say('And on Sundays?');
  await ctx.settle();
  await ctx.eraseTranscript('bed');
  await ctx.appendRecord({ kind: LOOP_KINDS.cursor, clear: { messageID: first }, payload: {} });

  await ctx.appendRecord({
    kind: LOOP_KINDS.compacted,
    clear: { turnID: null, requestID: null, zone: null },
    payload: { summary: 'Robin asked when the market opens.' },
  });

  await ctx.appendRecord({ kind: LOOP_KINDS.cleared, clear: { reason: 'import' }, payload: {} });
  await ctx.say('Is it open now?');
  await ctx.settle();

  expect(ctx.requests[2]?.messages).toStrictEqual([
    {
      role: 'user',
      text: expect.stringMatching(
        /^<system-message type="summary" [^>]+>\nThe transcript was shortened\. This is the summary you wrote of it:\n\nRobin asked when the market opens\.\n\nYou wrote this summary from recollection\. Before you rely on a decision in it, check its note or message ID\.\n<\/system-message [^>]+>$/u,
      ),
    },
    {
      role: 'user',
      text: expect.stringMatching(
        /^<system-message type="recent-turns" [^>]+>\n[^]*And on Sundays\?[^]*<\/system-message [^>]+>$/u,
      ),
    },
    { role: 'user', text: expect.stringContaining('Is it open now?') },
  ]);
});

test('it shows the time of an imported summary in the zone the transcript opened in, after a change of your zone too', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'At eight.' }, { text: 'Yes.' });

  await ctx.appendRecord({
    kind: LOOP_KINDS.compacted,
    clear: { turnID: null, requestID: null, zone: null },
    payload: { summary: 'Robin asked when the market opens.' },
  });

  await ctx.appendRecord({ kind: LOOP_KINDS.cleared, clear: { reason: 'import' }, payload: {} });

  ctx.zone.name = 'Asia/Tokyo';

  await ctx.say('When does it open?');
  await ctx.settle();

  ctx.zone.name = 'Europe/Lisbon';

  await ctx.say('Is it open now?');
  await ctx.settle();

  const summaries = ctx.requests.map((request) => request.messages[0]);

  expect(summaries).toStrictEqual([
    {
      role: 'user',
      text: expect.stringMatching(/^<system-message type="summary" id="\w+" at="[^"]+, Tokyo">/u),
    },
    summaries[0],
  ]);
});

test('it keeps the transcript when a message is forgotten', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' }, { text: 'Sure.' });

  const secret = await ctx.say('My locker code is QX7ZK-LOCKER-4417.');

  await ctx.settle();
  await ctx.forget(secret);

  const records = await ctx.readRecords();

  await ctx.say('What else?');
  await ctx.settle();

  expect(JSON.stringify(ctx.requests[1]?.messages)).toContain('QX7ZK-LOCKER-4417.');
  expect(records.filter((record) => record.erased)).toStrictEqual([]);
});

test('it keeps the summary when the owner forgets a message it covers, and sends the next request without a renewal', async () => {
  const ctx = await setupTest({ contextWindow: 1000 });

  ctx.script(
    {
      text: 'Pancakes it is.',
      usage: { inputTokens: 880, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    },
    { text: 'We settled on pancakes for Sunday.' },
    { text: 'Maple syrup, then.' },
    { text: 'Coffee too.' },
  );

  const first = await ctx.say('Pancakes for Sunday breakfast?');

  await ctx.settle();
  await ctx.say('Which syrup?');
  await ctx.settle();
  await ctx.forget(first);
  await ctx.say('And coffee?');
  await ctx.settle();

  expect(JSON.stringify(ctx.requests[3]?.messages)).toContain('pancakes for Sunday');
});

test('it finishes an answer when a message is forgotten midstream', async () => {
  const ctx = await setupTest();

  const slow = ctx.scriptHeld({ text: 'A slow answer about oats.' });

  ctx.script({ text: 'Next.' });

  await ctx.say('Hi.', false);

  const oats = await ctx.say('Tell me about oats.');

  await slow.entered;

  await ctx.forget(oats);

  slow.release();

  await ctx.settle();

  const log = await ctx.readLog();

  expect(log).toStrictEqual(['said: A slow answer about oats.', 'turn finished']);
  expect(ctx.requests).toHaveLength(1);
});

test('it lets a request go on when something that it does not hold is forgotten', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Noted.' });

  const plums = await ctx.say('Plums are ripe.');

  await ctx.settle();
  await ctx.startFresh();

  const slow = ctx.scriptHeld({ text: 'Oats need rain.' });

  await ctx.say('Tell me about oats.');

  await slow.entered;

  await ctx.forget(plums);
  await ctx.settle();

  slow.release();

  await ctx.settle();

  const log = await ctx.readLog();

  expect({ log, requests: ctx.requests.length }).toStrictEqual({
    log: ['said: Noted.', 'turn finished', 'said: Oats need rain.', 'turn finished'],
    requests: 2,
  });
});

test.each([
  { title: 'a thread that is there for good', threadID: 'bed' },
  { title: 'a thread with a run', threadID: 'tide' },
])(
  'it makes the turn of $title wait once on a refused key, counts no try, and goes on when the key is replaced',
  async (row) => {
    const ctx = await setupTest();

    await ctx.plant('tide');

    ctx.script(
      { fail: { error: 'auth', detail: 'the reply was a 401' } },
      { text: 'High tide is at noon.' },
    );

    await ctx.sayTo(row.threadID, 'When is high tide?');
    await ctx.settle();

    for (const waitMs of [500, 60_000, 60_000]) {
      ctx.clock.advance(waitMs);

      await ctx.settle();
    }

    const whileRefused = ctx.requests.length;

    await ctx.connect('greenhouse');
    await ctx.settle();

    const wait = {
      kind: 'model',
      provider: 'greenhouse',
      text: 'The greenhouse refused its key.',
    } as const;

    expect({
      whileRefused,
      requests: ctx.requests.length,
      ends: ctx.turnEnds.map((end) => end.outcome),
      waits: ctx.updates.flatMap((update) =>
        update.kind === 'model-wait' ? [update.waitsFor] : [],
      ),
      isOver: ctx.updates.some((update) => update.kind === 'retry-wait-ended'),
    }).toStrictEqual({
      whileRefused: 1,
      requests: 2,
      ends: ['finished'],
      waits: [wait],
      isOver: true,
    });
  },
);

test.each([
  { title: 'connects the provider again', provider: 'greenhouse' },
  { title: 'chooses another provider', provider: 'orchard' },
])(
  'it goes on within a second once the user $title, after a night of hourly tries with a refused key',
  async (row) => {
    const ctx = await setupTest();

    const hourlyTries = 9;

    ctx.script({ fail: { error: 'auth', detail: 'the reply was a 401' } });

    await ctx.say('When is high tide?');
    await ctx.settle();

    for (let hour = 1; hour <= hourlyTries; hour += 1) {
      ctx.script({ fail: { error: 'auth', detail: 'the reply was a 401' } });

      // A refusal stands for an hour, and then the key is tried again.
      ctx.model.refused.delete('greenhouse');
      ctx.clock.advance(60 * 60_000);

      await ctx.settle();
    }

    const refused = ctx.requests.length;

    ctx.script({ text: 'High tide is at noon.' });

    ctx.model.provider = row.provider;

    await ctx.connect(row.provider);
    await ctx.settle();

    ctx.clock.advance(1000);

    await ctx.settle();

    expect({ refused, log: await ctx.readLog() }).toStrictEqual({
      refused: 1 + hourlyTries,
      log: ['said: High tide is at noon.', 'turn finished'],
    });
  },
);

test.each([{ threadID: 'bed' }, { threadID: 'ridge' }])(
  'it sends at once with a new key while $threadID pauses after refusals that nothing marked',
  async (row) => {
    const ctx = await setupTest({
      onRequestPriced: () => {
        ctx.model.refused.clear();
      },
    });

    const refused = { fail: { error: 'auth', detail: 'the reply was a 401' } } as const;

    ctx.script(refused, refused, { text: 'Hello.' });

    if (row.threadID === 'ridge') {
      await ctx.plant('ridge');
    }

    await ctx.sayTo(row.threadID, 'Hi.');
    await ctx.settle();

    const paused = ctx.requests.length;

    await ctx.connect('greenhouse');
    await ctx.settle();

    expect([paused, ctx.requests.length]).toStrictEqual([2, 3]);
  },
);

test('it goes on at once with another provider that the user chooses, while the turn waits after refused keys that nothing marked', async () => {
  const forgets = { refusal: () => {} };

  const ctx = await setupTest({
    onRequestPriced: () => {
      forgets.refusal();
    },
  });

  forgets.refusal = () => {
    ctx.model.refused.clear();
  };

  ctx.script(
    ...Array.from({ length: 6 }, () => ({
      fail: { error: 'auth', detail: 'the reply was a 401' } as const,
    })),
    { text: 'High tide is at noon.' },
  );

  await ctx.say('When is high tide?');
  await ctx.settle();

  for (const waitMs of [500, 1000, 2000, 4000]) {
    ctx.clock.advance(waitMs);

    await ctx.settle();
  }

  const refusedAtMs = ctx.clock.now();

  const retry = await ctx.readRetry();

  const refused = ctx.requests.length;

  ctx.model.provider = 'orchard';

  await ctx.connect('orchard');
  await ctx.settle();

  const records = await ctx.readRecords();

  expect({
    refused,
    retry,
    sentTo: records.flatMap((record) =>
      record.kind === 'request-started' ? [record.choice.provider] : [],
    ),
    log: await ctx.readLog(),
  }).toStrictEqual({
    refused: 6,
    retry: { reason: 'auth', nextAtMs: refusedAtMs + 8000 },
    sentTo: [...Array.from({ length: 6 }, () => 'greenhouse'), 'orchard'],
    log: ['said: High tide is at noon.', 'turn finished'],
  });
});

test('it goes on within a minute of a new key after a restart, while the turn waits minutes after refused keys that nothing marked', async () => {
  const forgets = { refusal: () => {} };

  const ctx = await setupTest({
    onRequestPriced: () => {
      forgets.refusal();
    },
  });

  forgets.refusal = () => {
    ctx.model.refused.clear();
  };

  ctx.script(
    ...Array.from({ length: 11 }, () => ({
      fail: { error: 'auth', detail: 'the reply was a 401' } as const,
    })),
    { text: 'High tide is at noon.' },
  );

  await ctx.say('When is high tide?');
  await ctx.settle();

  for (const waitMs of [500, 1000, 2000, 4000, 8000, 16_000, 32_000]) {
    ctx.clock.advance(waitMs);

    await ctx.settle();
  }

  // The next waits are of 64 and 128 seconds, and the turn is looked at each minute of them.
  for (const waitMs of [60_000, 4000, 60_000, 60_000, 8000]) {
    ctx.clock.advance(waitMs);

    await ctx.settle();
  }

  const refused = ctx.requests.length;

  await ctx.restart();
  await ctx.connect('greenhouse');

  ctx.clock.advance(60_000);

  await ctx.settle();

  expect({ refused, log: await ctx.readLog() }).toStrictEqual({
    refused: 11,
    log: ['said: High tide is at noon.', 'turn finished'],
  });
});

test('it goes on within a minute of a new key after a restart, while a rate limit from before the refused key still stands', async () => {
  const forgets = { refusal: () => {} };

  const ctx = await setupTest({
    onRequestPriced: () => {
      forgets.refusal();
    },
  });

  forgets.refusal = () => {
    ctx.model.refused.clear();
  };

  ctx.script(
    { fail: { error: 'rate_limit', detail: 'busy', retryAtMs: ctx.clock.now() + 600_000 } },
    { fail: { error: 'auth', detail: 'the reply was a 401' } },
    { text: 'High tide is at noon.' },
  );

  await ctx.say('When is high tide?');
  await ctx.settle();
  await ctx.say('Please check.');
  await ctx.settle();

  const refused = ctx.requests.length;

  await ctx.restart();
  await ctx.connect('greenhouse');

  ctx.clock.advance(60_000);

  await ctx.settle();

  expect({ refused, log: await ctx.readLog() }).toStrictEqual({
    refused: 2,
    log: ['said: High tide is at noon.', 'turn finished'],
  });
});

test('it stays off the refused provider once the user chose another, until that one is connected', async () => {
  const forgets = { refusal: () => {} };

  const ctx = await setupTest({
    onRequestPriced: () => {
      forgets.refusal();
    },
  });

  forgets.refusal = () => {
    ctx.model.refused.clear();
  };

  ctx.script(
    { fail: { error: 'auth', detail: 'the reply was a 401' } },
    { fail: { error: 'auth', detail: 'the reply was a 401' } },
    { text: 'High tide is at noon.' },
  );

  await ctx.say('When is high tide?');
  await ctx.settle();

  ctx.model.provider = 'orchard';

  ctx.model.refused.add('orchard');

  // The wait after the refusals is over by then, and the orchard still has no key.
  ctx.clock.advance(60_000);

  await ctx.settle();

  const whileWaiting = ctx.requests.length;

  await ctx.connect('orchard');
  await ctx.settle();

  const records = await ctx.readRecords();

  expect({
    whileWaiting,
    sentTo: records.flatMap((record) =>
      record.kind === 'request-started' ? [record.choice.provider] : [],
    ),
    log: await ctx.readLog(),
  }).toStrictEqual({
    whileWaiting: 2,
    sentTo: ['greenhouse', 'greenhouse', 'orchard'],
    log: ['said: High tide is at noon.', 'turn finished'],
  });
});

test("it goes on within a second once the user connects the provider again, in a run's turn and after nixie restarted in the night", async () => {
  const ctx = await setupTest();

  const hourlyTries = 9;

  await ctx.plant('tide');

  ctx.script({ fail: { error: 'auth', detail: 'the reply was a 401' } });

  await ctx.sayTo('tide', 'When is high tide?');
  await ctx.settle();

  for (let hour = 1; hour <= hourlyTries; hour += 1) {
    ctx.script({ fail: { error: 'auth', detail: 'the reply was a 401' } });

    await ctx.restart();

    ctx.model.refused.delete('greenhouse');
    ctx.clock.advance(60 * 60_000);

    await ctx.settle();
  }

  await ctx.restart();

  const refused = ctx.requests.length;

  ctx.script({ text: 'High tide is at noon.' });

  await ctx.connect('greenhouse');
  await ctx.settle();

  ctx.clock.advance(1000);

  await ctx.settle();

  expect({
    refused,
    requests: ctx.requests.length,
    ends: ctx.turnEnds.map((end) => end.outcome),
  }).toStrictEqual({
    refused: 1 + hourlyTries,
    requests: 2 + hourlyTries,
    ends: ['finished'],
  });
});

test('it asks for the summary within a second once the user connects the provider again, after a night of hourly tries', async () => {
  const ctx = await setupTest({ contextWindow: 1000 });

  const hourlyTries = 9;
  const usage = { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 };

  ctx.script({ text: 'Hello.', usage }, { fail: { error: 'auth', detail: 'the reply was a 401' } });

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.say('Again.');
  await ctx.settle();

  for (let hour = 1; hour <= hourlyTries; hour += 1) {
    ctx.script({ fail: { error: 'auth', detail: 'the reply was a 401' } });
    ctx.model.refused.delete('greenhouse');
    ctx.clock.advance(60 * 60_000);

    await ctx.settle();
  }

  const refused = ctx.priced.filter((end) => end.error === 'auth').map((end) => end.purpose);

  ctx.script({ text: 'We said hello.' }, { text: 'Again to you.' });

  await ctx.connect('greenhouse');
  await ctx.settle();

  ctx.clock.advance(1000);

  await ctx.settle();

  expect({ refused, log: await ctx.readLog() }).toStrictEqual({
    refused: Array.from({ length: 1 + hourlyTries }, () => 'compaction'),
    log: ['said: Hello.', 'turn finished', 'said: Again to you.', 'turn finished'],
  });
});

test.each([
  {
    title: 'uses the replacement after a task model name disappears',
    wait: { kind: 'model', provider: null, text: 'The named model is gone.' } as const,
    provider: 'orchard',
  },
  {
    title: 'keeps the original choice after a sandbox wait',
    wait: { kind: 'sandbox-host' } as const,
    provider: 'greenhouse',
  },
  {
    title: 'keeps the original choice when its provider recovers',
    wait: { kind: 'model', provider: 'greenhouse', text: 'Disconnected.' } as const,
    provider: 'greenhouse',
  },
])('it $title mid-turn', async (row) => {
  const ctx = await setupTest({ tools: [buildNoteTool()] });

  const first = ctx.scriptHeld({ toolUses: [{ name: 'notes_write', input: { text: 'Prune.' } }] });

  ctx.script({ text: 'Written.' });

  await ctx.say('Write the note.');

  await first.entered;

  ctx.model.waitsFor = row.wait;

  first.release();

  await ctx.settle();

  const waiting = ctx.requests.length;

  ctx.model.provider = 'orchard';
  ctx.model.waitsFor = null;

  ctx.clock.advance(60_000);

  await ctx.settle();

  const records = await ctx.readRecords();

  expect({
    waiting,
    sentTo: records.flatMap((record) =>
      record.kind === 'request-started' ? [record.choice.provider] : [],
    ),
  }).toStrictEqual({ waiting: 1, sentTo: ['greenhouse', row.provider] });
});

test.each([
  { model: 'greenhouse-2', renewals: ['model'] },
  { model: 'greenhouse-1', renewals: [] },
])('it keeps the task on $model after restarting during a model wait', async (row) => {
  const ctx = await setupTest({ tools: [buildNoteTool()] });

  await ctx.plant('peas');

  const first = ctx.scriptHeld({ toolUses: [{ name: 'notes_write', input: { text: 'Prune.' } }] });
  const second = ctx.scriptHeld({ toolUses: [{ name: 'notes_write', input: { text: 'Feed.' } }] });

  ctx.script({ text: 'Written.' });

  await ctx.sayTo('peas', 'Write the note.');

  await first.entered;

  ctx.model.waitsFor = { kind: 'model', provider: null, text: 'The named model is gone.' };

  first.release();

  await ctx.settle();

  const waiting = ctx.requests.length;

  ctx.model.name = row.model;
  ctx.model.waitsFor = null;

  await ctx.restart();

  ctx.clock.advance(60_000);

  await second.entered;

  ctx.model.name = 'greenhouse-3';

  second.release();

  await ctx.settle();

  const records = await ctx.readRecords('peas');

  expect({
    waiting,
    models: records.flatMap((record) =>
      record.kind === 'request-started' ? [record.choice.model] : [],
    ),
    renewals: records.flatMap((record) => (record.kind === 'renewed' ? [record.reason] : [])),
  }).toStrictEqual({
    waiting: 1,
    models: ['greenhouse-1', row.model, row.model],
    renewals: [...row.renewals],
  });
});

test('it keeps a turn on the model it began with, and opens the next one on the new choice', async () => {
  const ctx = await setupTest({ tools: [buildNoteTool()] });

  const first = ctx.scriptHeld({ toolUses: [{ name: 'notes_write', input: { text: 'Water.' } }] });

  ctx.script({ text: 'Read.' }, { text: 'Hello.' });

  await ctx.say('Read the note.');

  await first.entered;

  ctx.model.provider = 'orchard';

  first.release();

  await ctx.settle();
  await ctx.say('Hi.');
  await ctx.settle();

  const records = await ctx.readRecords();

  expect({
    sentTo: records.flatMap((record) =>
      record.kind === 'request-started' ? [record.choice?.provider] : [],
    ),
    openedAt: records.flatMap((record) =>
      record.kind === 'opened' ? [[record.reason, record.provider]] : [],
    ),
  }).toStrictEqual({
    sentTo: ['greenhouse', 'greenhouse', 'orchard'],
    openedAt: [
      ['first', 'greenhouse'],
      ['model', 'orchard'],
    ],
  });
});

test('it lets a waiting turn go on with another provider that the user chooses, on a new transcript', async () => {
  const ctx = await setupTest();

  ctx.script({ fail: { error: 'auth', detail: 'the reply was a 401' } }, { text: 'Hello.' });

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.model.provider = 'orchard';

  await ctx.connect('orchard');
  await ctx.settle();

  const records = await ctx.readRecords();

  expect({
    log: await ctx.readLog(),
    openedAt: records.flatMap((record) => (record.kind === 'opened' ? [record.provider] : [])),
  }).toStrictEqual({
    log: ['said: Hello.', 'turn finished'],
    openedAt: ['greenhouse', 'orchard'],
  });
});

test('it gives the model that a turn moves to the calls and results of the turn so far, without the reasoning', async () => {
  const ctx = await setupTest({ tools: [buildNoteTool()] });

  ctx.script(
    {
      reasoning: [{ type: 'reasoning', text: 'A note is best.', signature: 'sig-note' }],
      toolUses: [{ name: 'notes_write', input: { text: 'Water the ferns.' } }],
    },
    { fail: { error: 'auth', detail: 'the reply was a 401' } },
    { text: 'It is saved.' },
  );

  await ctx.say('Save a note about the ferns.');
  await ctx.settle();

  ctx.model.provider = 'orchard';

  await ctx.connect('orchard');
  await ctx.settle();

  expect({
    messages: ctx.requests[2]?.messages,
    uses: ctx.uses.length,
    log: await ctx.readLog(),
  }).toStrictEqual({
    messages: [
      { role: 'user', text: expect.stringContaining('Save a note about the ferns.') },
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-use',
            id: expect.any(String),
            name: 'notes_write',
            input: { text: 'Water the ferns.' },
          },
        ],
        source: expect.any(Object),
      },
      {
        role: 'result',
        toolUseID: expect.any(String),
        name: 'notes_write',
        isError: false,
        text: 'Saved note n1: {"text":"Water the ferns."}',
      },
    ],
    uses: 1,
    log: ['said: It is saved.', 'turn finished'],
  });
});

test('it says that calls are gone to the model that a turn moves to after a rebuild took them out', async () => {
  const ctx = await setupTest({ tools: [buildNoteTool()] });

  ctx.script(
    { toolUses: [{ name: 'notes_write', input: { text: 'Water the ferns.' } }] },
    { fail: { error: 'overflow', detail: 'prompt is too long' } },
    { fail: { error: 'auth', detail: 'the reply was a 401' } },
    { text: 'I will check first.' },
  );

  await ctx.say('Save a note about the ferns.');
  await ctx.settle();

  ctx.model.provider = 'orchard';

  await ctx.connect('orchard');
  await ctx.settle();

  const renewals = await ctx.readRenewals();

  expect({ renewals, messages: ctx.requests[3]?.messages }).toStrictEqual({
    renewals: ['overflow', 'definitions'],
    messages: [{ role: 'user', text: expect.stringContaining('Save a note about the ferns.') }],
  });
});

test('it ends a request whose model says nothing for too long, and tries again', async () => {
  const ctx = await setupTest({ silentAfterMs: 60_000 });

  const silent = ctx.scriptHeld({});

  ctx.script({ text: 'Hello.' });

  await ctx.say('Hi.');

  await silent.entered;

  ctx.clock.advance(60_000);

  await ctx.settle();

  const failed = ctx.priced.map((end) => end.error);

  ctx.clock.advance(30_000);

  await ctx.settle();

  expect({ failed, log: await ctx.readLog() }).toStrictEqual({
    failed: ['server_error'],
    log: ['said: Hello.', 'turn finished'],
  });
});

test('it prices a request that fell silent by what it had used', async () => {
  const usage = { inputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 7 };
  const entered = Promise.withResolvers<void>();

  const provider: ModelProvider = {
    stream: (_request, signal) =>
      new ReadableStream<ModelEvent>({
        start: (controller) => {
          signal.addEventListener('abort', () => {
            controller.enqueue({ kind: 'failed', error: 'unknown', detail: 'stopped', usage });
            controller.close();
          });

          entered.resolve();
        },
      }),
  };

  const ctx = await setupTest({ provider, silentAfterMs: 60_000 });

  await ctx.say('Hi.');

  await entered.promise;

  ctx.clock.advance(60_000);

  await ctx.settle();

  expect(ctx.priced.map((end) => [end.error, end.usage])).toStrictEqual([['server_error', usage]]);
});

test('it tells whoever prices requests where each one went and when it began, a summary and one that a restart cut too', async () => {
  const ctx = await setupTest({ contextWindow: 1000 });

  const usage = { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 };

  ctx.script(
    { text: 'Hello.', usage },
    { text: 'We said hello.' },
    { text: 'Cut.', gate: new Promise(() => {}) },
  );

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.say('Again.');
  await ctx.settle();

  ctx.script({ text: 'Back.' });

  await ctx.crashNow();

  const records = await ctx.readRecords();

  const starts = records.flatMap((record) =>
    record.kind === 'request-started' ? [record.seq] : [],
  );

  expect({
    ends: ctx.priced.map((end) => [
      end.feature,
      end.threadID,
      end.provider,
      end.model,
      end.purpose,
    ]),
    startedSeqs: ctx.priced.map((end) => end.startedSeq),
  }).toStrictEqual({
    ends: [
      ['garden', 'bed', 'greenhouse', 'greenhouse-1', 'turn'],
      ['garden', 'bed', 'greenhouse', 'greenhouse-1', 'compaction'],
      ['garden', 'bed', 'greenhouse', 'greenhouse-1', 'turn'],
      ['garden', 'bed', 'greenhouse', 'greenhouse-1', 'turn'],
    ],
    startedSeqs: starts,
  });
});

test('it waits when the provider refuses the key of a summary request, and asks for the summary again once it is connected', async () => {
  const ctx = await setupTest({ contextWindow: 1000 });

  const usage = { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 };

  ctx.script(
    { text: 'Hello.', usage },
    { fail: { error: 'auth', detail: 'the reply was a 401' } },
    { text: 'We said hello.' },
    { text: 'Again to you.' },
  );

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.say('Again.');
  await ctx.settle();

  const waits = ctx.updates.flatMap((update) =>
    update.kind === 'model-wait' ? [update.waitsFor.kind] : [],
  );

  await ctx.connect('greenhouse');
  await ctx.settle();

  expect({
    waits,
    ends: ctx.priced.map((end) => [end.purpose, end.error]),
    log: await ctx.readLog(),
  }).toStrictEqual({
    waits: ['model'],
    ends: [
      ['turn', null],
      ['compaction', 'auth'],
      ['compaction', null],
      ['turn', null],
    ],
    log: ['said: Hello.', 'turn finished', 'said: Again to you.', 'turn finished'],
  });
});

test('it keeps the end of a request when the hook that prices it throws', async () => {
  const ctx = await setupTest({
    onRequestPriced: () => {
      throw new Error('the till is shut');
    },
  });

  ctx.script({ text: 'Hello.' });

  await ctx.say('Hi.');
  await ctx.settle();

  const log = await ctx.readLog();

  expect(log).toStrictEqual(['said: Hello.', 'turn finished']);
});

test("it erases every record of a thread's transcript", async () => {
  const ctx = await setupTest();

  await ctx.plant('photos');

  ctx.script({ text: 'Sorted the beach photos.' });

  await ctx.sayTo('photos', 'Sort the photos from the beach trip.');
  await ctx.settle();
  await ctx.eraseTranscript('photos');

  const records = await ctx.readRecords('photos');

  expect(records.map((record) => [record.kind, record.erased])).toStrictEqual([
    ['input', true],
    ['opened', true],
    ['context', true],
    ['request-started', true],
    ['message', true],
    ['turn-ended', true],
  ]);
});

test.each([
  { title: 'warns a thread that is there for good', threadID: 'bed', isWarned: true },
  { title: 'leaves out a thread with a run', threadID: 'prices', isWarned: false },
])('it $title before compaction', async (row) => {
  const ctx = await setupTest({ contextWindow: 1000 });

  await ctx.plant('prices');

  ctx.script(
    {
      text: 'Pancakes it is.',
      usage: { inputTokens: 750, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    },
    { text: 'Maple syrup.' },
  );

  await ctx.sayTo(row.threadID, 'Pancakes for Sunday?');
  await ctx.settle();
  await ctx.sayTo(row.threadID, 'Which syrup?');
  await ctx.settle();

  expect(
    JSON.stringify(ctx.requests[1]?.messages).includes('nixie will replace this conversation'),
  ).toBe(row.isWarned);
});

test("it ends a run's open turn once the thread works for its next run, and tells the feature nothing of the old one", async () => {
  const ctx = await setupTest();

  await ctx.plant('tide');

  ctx.script({ fail: { error: 'overloaded', detail: 'busy' } }, { text: 'High tide is at 6.' });

  await ctx.sayTo('tide', 'Check the tide for run one.');
  await ctx.settle();
  await ctx.finish('tide', 'open');
  await ctx.plantAgain('tide', 'run-tide-2');
  await ctx.sayTo('tide', 'Check the tide for run two.');
  await ctx.settle();

  const records = await ctx.readRecords('tide');

  expect({
    ended: records.flatMap((record) => (record.kind === 'turn-ended' ? [record.outcome] : [])),
    turns: ctx.turnEnds.map((end) => [end.outcome, end.run?.id]),
  }).toStrictEqual({
    ended: ['interrupted', 'finished'],
    turns: [['finished', 'run-tide-2']],
  });
});

test('it sends nothing when the send check refuses the place the model is at, and sends once your rules allow it', async () => {
  const ctx = await setupTest();

  ctx.model.isAllowed = false;

  ctx.script({ text: 'Pancakes it is.' });

  await ctx.say('Pancakes for Sunday?');
  await ctx.settle();

  const refused = await ctx.readRecords();

  ctx.model.isAllowed = true;

  ctx.clock.advance(500);

  await ctx.settle();

  const allowed = await ctx.readRecords();

  const countStarts = (records: typeof refused) =>
    records.filter((record) => record.kind === 'request-started').length;

  expect({
    whileRefused: countStarts(refused),
    onceAllowed: countStarts(allowed),
    requests: ctx.requests.length,
    ends: ctx.turnEnds.map((end) => end.outcome),
  }).toStrictEqual({ whileRefused: 0, onceAllowed: 1, requests: 1, ends: ['finished'] });
});

test('it lets a turn whose place your rules refuse go on with a model that you choose elsewhere', async () => {
  const ctx = await setupTest({ tools: [buildNoteTool()] });

  const first = ctx.scriptHeld({ toolUses: [{ name: 'notes_write', input: { text: 'Water.' } }] });
  const second = ctx.scriptHeld({ toolUses: [{ name: 'notes_write', input: { text: 'Feed.' } }] });

  ctx.script({ text: 'Written.' });

  await ctx.say('Write the note.');

  await first.entered;

  ctx.model.isAllowed = false;

  first.release();

  await ctx.settle();

  const whileRefused = ctx.requests.length;

  ctx.model.provider = 'orchard';

  ctx.clock.advance(60_000);

  await second.entered;

  // The turn keeps the model it went on with, whatever is chosen next.
  ctx.model.provider = 'meadow';

  second.release();

  await ctx.settle();

  const records = await ctx.readRecords();

  expect({
    whileRefused,
    sentTo: records.flatMap((record) =>
      record.kind === 'request-started' ? [record.choice?.provider] : [],
    ),
    log: await ctx.readLog(),
  }).toStrictEqual({
    whileRefused: 1,
    sentTo: ['greenhouse', 'orchard', 'orchard'],
    log: ['said: Written.', 'turn finished'],
  });
});

test('it keeps a task waiting, and fails no turn of it, while your rules refuse the place the model is at', async () => {
  const ctx = await setupTest();

  ctx.model.isAllowed = false;

  await ctx.plant('tide');
  await ctx.sayTo('tide', 'Check the tide.');
  await ctx.settle();

  for (const waitMs of [500, 1000, 5000, 60_000]) {
    ctx.clock.advance(waitMs);

    await ctx.settle();
  }

  const records = await ctx.readRecords('tide');

  expect({
    requests: ctx.requests.length,
    ends: ctx.turnEnds,
    ended: records.filter((record) => record.kind === 'turn-ended'),
    waits: ctx.updates.filter((update) => update.kind.includes('wait')),
  }).toStrictEqual({
    requests: 0,
    ends: [],
    ended: [],
    waits: [
      {
        kind: 'model-wait',
        threadID: 'tide',
        turnID: expect.any(String),
        waitsFor: {
          kind: 'place',
          origin: 'https://models.garden.test',
          text: 'nixie may not send to https://models.garden.test: The gate is shut.',
        },
      },
    ],
  });
});

test('it shows the owner why each request of a failed turn ended, in the transcript', async () => {
  const ctx = await setupTest();

  ctx.script({
    fail: { error: 'invalid_request', detail: 'the provider closed the stream early' },
  });

  await ctx.say('Pancakes for Sunday?');
  await ctx.settle();

  const transcript = await ctx.readTranscript();

  expect(
    transcript
      .filter((entry) => entry.kind === 'request-ended' || entry.kind === 'turn-ended')
      .map((entry) => [entry.kind, entry.text]),
  ).toStrictEqual([
    ['request-ended', JSON.stringify({ detail: 'the provider closed the stream early' })],
    ['turn-ended', null],
  ]);
});

test('it stops a thread that is there for good after a restart cut and two sandbox failures in a row, and answers the next message', async () => {
  const ctx = await setupTest();

  const cut = ctx.scriptHeld({ text: 'Half an answer' });

  ctx.script(
    { fail: { error: 'sandbox', detail: 'the sandbox went away' } },
    { fail: { error: 'sandbox', detail: 'the sandbox went away' } },
    { text: 'Back now.' },
  );

  await ctx.say('Hi.');

  await cut.entered;

  await ctx.crashNow();

  ctx.clock.advance(60_000);

  await ctx.settle();
  await ctx.say('Still there?');
  await ctx.settle();

  const log = await ctx.readLog();

  expect(log).toStrictEqual([
    'turn failed: nixie could not answer: the model did not answer 3 requests in a row. Write again to retry.',
    'said: Back now.',
    'turn finished',
  ]);
});

test('it retries a passing failure past three tries on a thread that is there for good, doubling the wait', async () => {
  const ctx = await setupTest();

  const busy: ScriptedReply = { fail: { error: 'overloaded', detail: 'the provider is busy' } };

  ctx.script(busy, busy, busy, { text: 'Sorry for the wait.' });

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.clock.advance(30_000);

  await ctx.settle();

  ctx.clock.advance(59_999);

  await ctx.settle();

  const early = ctx.requests.length;

  ctx.clock.advance(1);

  await ctx.settle();

  ctx.clock.advance(120_000);

  await ctx.settle();

  const log = await ctx.readLog();

  expect({ early, requests: ctx.requests.length, log }).toStrictEqual({
    early: 2,
    requests: 4,
    log: ['said: Sorry for the wait.', 'turn finished'],
  });
});

test('it cuts the wait once for the owner under a lasting overload, and waits out each later one, across a restart too', async () => {
  const ctx = await setupTest();

  const busy: ScriptedReply = { fail: { error: 'overloaded', detail: 'the provider is busy' } };

  ctx.script(busy, busy, busy);

  await ctx.say('Are you there?');
  await ctx.settle();
  await ctx.say('Hello?', false);
  await ctx.say('Anyone?');
  await ctx.settle();

  const afterMessages = ctx.requests.length;

  await ctx.restart();

  const afterRestart = ctx.requests.length;

  ctx.clock.advance(59_999);

  await ctx.settle();

  const beforeWait = ctx.requests.length;

  ctx.clock.advance(1);

  await ctx.settle();

  expect({ afterMessages, afterRestart, beforeWait, afterWait: ctx.requests.length }).toStrictEqual(
    { afterMessages: 2, afterRestart: 2, beforeWait: 2, afterWait: 3 },
  );
});

test('it sends the same bytes for what it kept, across a restart and a change of your zone', async () => {
  const ctx = await setupTest({
    readContext: () => [() => Promise.resolve([{ title: 'Garden', text: 'The beans are up.' }])],
  });

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { text: 'Dug.' },
    { text: 'Good evening.' },
    { text: 'Good night.' },
  );

  await ctx.say('Dig the north bed.');
  await ctx.settle();

  ctx.zone.name = 'Asia/Tokyo';

  await ctx.restart({ appVersion: '2.1.0' });
  await ctx.say('Hi.');
  await ctx.settle();

  ctx.zone.name = 'Europe/Lisbon';

  await ctx.restart();
  await ctx.say('Bye.');
  await ctx.settle();

  const sent = ctx.requests.map((request) => request.messages.map((one) => JSON.stringify(one)));
  const last = sent.at(-1) ?? [];
  const cities = last.map((one) => /, (?<city>UTC|Tokyo|Lisbon)\\"/u.exec(one)?.groups?.['city']);

  expect({
    isKept: sent.map(
      (messages) => messages.join('\n') === last.slice(0, messages.length).join('\n'),
    ),
    cities: [...new Set(cities.filter((city) => city !== undefined))],
    openings: new Set(ctx.requests.map((request) => request.cacheKey)).size,
  }).toStrictEqual({
    isKept: [true, true, true, true],
    cities: ['UTC', 'Tokyo', 'Lisbon'],
    openings: 1,
  });
});
