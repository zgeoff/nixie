import { expect, test } from 'bun:test';
import { geminiAudioAPIURL } from '@heynixie/audio-gemini/mocks';
import { readBudgetLedger } from '@heynixie/budgets';
import { startTestListen } from '@heynixie/connectors/test-utils';
import { makeKeyedFetch } from '@heynixie/egress/test-utils';
import { readRecords } from '@heynixie/log/records';
import { removeTestRecordKey } from '@heynixie/log/test-utils';
import { network } from '@heynixie/mock-server';
import { buildMP3Bytes } from '@heynixie/testing';
import { runClockUntil } from '@zgeoff/testing/clock';
import { HttpResponse, http } from 'msw';
import invariant from 'tiny-invariant';
import { startListenPart } from './start-listen-part';

// The listen tool behind the real tool endpoint, the listener that the listen part builds from the
// settings, and a fake Gemini API on the test network.
async function setupTest() {
  const geminiKey = 'gem-live-key-4f9c2b7a';

  const part = await startListenPart({
    isHarnessed: false,
    listenSettings: {
      fetch: makeKeyedFetch('x-goog-api-key', geminiKey),
      apiURL: geminiAudioAPIURL,
      model: 'model-b',
      priceMicrosPerSecond: 50,
      priceMicrosPerCall: 4000,
    },
  });

  const asked: { readonly key: string | null; readonly body: unknown }[] = [];

  const ctx = await startTestListen({ listener: part.listener });

  const song = buildMP3Bytes(214);

  const sequence = await ctx.seedAudio({ bytes: song, durationSeconds: 214 });

  return {
    ...ctx,
    geminiKey,
    song,
    sequence,
    file: { eventID: String(sequence), number: 1 },

    // what each request to Gemini sent
    asked,

    answered: {
      status: 'completed',
      steps: [
        { type: 'model_output', content: [{ type: 'text', text: 'The chorus lifts a third.' }] },
      ],
      usage: { total_input_tokens: 6848, total_output_tokens: 40 },
    },
    unavailable: { error: { status: 'UNAVAILABLE', message: 'busy' } },
    readSpentMicros: async () => {
      const ledger = await readBudgetLedger(ctx.log.writer.db, ctx.budgets, 'listen-day');

      return ledger?.spentMicros;
    },
    readStoredText: async () => {
      const records = await readRecords(ctx.log, { afterSequence: 0 });

      return JSON.stringify(records);
    },

    // a failure that billed nothing is retried after waits on the test's clock, and the real network
    // answers each attempt in between
    callUntilAnswered: async (input: Parameters<typeof ctx.call>[0]) => {
      const replies: Awaited<ReturnType<typeof ctx.call>>[] = [];

      const answered = (async () => {
        const reply = await ctx.call(input);

        replies.push(reply);
      })();

      await runClockUntil(ctx.clock, () => replies.length === 1, { maxMs: 3_600_000 });
      await answered;

      const [reply] = replies;

      invariant(reply !== undefined, 'the call answered');

      return reply;
    },
  };
}

test('it answers a question and a follow-up about the same dropped file through Gemini', async () => {
  const ctx = await setupTest();

  const answers = ['The chorus lifts a third.', 'The drums drop out.'];

  network.use(
    http.post(`${geminiAudioAPIURL}/interactions`, async (info) => {
      ctx.asked.push({ key: null, body: await info.request.clone().json() });

      const text = answers[ctx.asked.length - 1];

      return HttpResponse.json({
        steps: [{ type: 'model_output', content: [{ type: 'text', text }] }],
      });
    }),
  );

  const first = await ctx.read({ audio: ctx.file, question: 'what does the vocal do?' });
  const second = await ctx.read({ audio: ctx.file, question: 'and the drums?' });

  const encoded = Buffer.from(ctx.song).toString('base64');

  expect([first['answer'], second['answer']]).toStrictEqual(answers);

  expect(ctx.asked.map((request) => request.body)).toMatchObject([
    {
      input: [
        { text: expect.stringContaining('what does the vocal do?') },
        { type: 'audio', mime_type: 'audio/mpeg', data: encoded },
      ],
    },
    {
      input: [
        { text: expect.stringContaining('and the drums?') },
        { type: 'audio', mime_type: 'audio/mpeg', data: encoded },
      ],
    },
  ]);
});

test('it refuses a file over a limit before any call to Gemini', async () => {
  const ctx = await setupTest();
  const long = await ctx.seedAudio({ bytes: buildMP3Bytes(10), durationSeconds: 21 * 60 });

  network.use(
    http.post(`${geminiAudioAPIURL}/interactions`, async (info) => {
      ctx.asked.push({ key: null, body: await info.request.clone().json() });

      return HttpResponse.json(ctx.answered);
    }),
  );

  const reply = await ctx.call({ audio: { eventID: String(long), number: 1 }, question: 'what?' });

  expect([JSON.stringify(reply), ctx.asked]).toStrictEqual([
    expect.stringContaining('audio over the limit'),
    [],
  ]);
});

test('it returns audio unavailable after a forget, with no call to Gemini', async () => {
  const ctx = await setupTest();

  network.use(
    http.post(`${geminiAudioAPIURL}/interactions`, async (info) => {
      ctx.asked.push({ key: null, body: await info.request.clone().json() });

      return HttpResponse.json(ctx.answered);
    }),
  );

  await removeTestRecordKey(ctx.log, ctx.sequence);

  const reply = await ctx.call({ audio: ctx.file, question: 'what is this?' });

  expect([JSON.stringify(reply), ctx.asked]).toStrictEqual([
    expect.stringContaining('audio unavailable'),
    [],
  ]);
});

test('it charges the price of the whole file when Gemini answers, and keeps the charge', async () => {
  const ctx = await setupTest();

  network.use(
    http.post(`${geminiAudioAPIURL}/interactions`, () => HttpResponse.json(ctx.answered)),
  );

  await ctx.call({ audio: ctx.file, question: 'the chorus?', from: '01:10', to: '02:05' });

  const spentMicros = await ctx.readSpentMicros();

  expect(spentMicros).toBe(4000 + 214 * 50);
});

test('it credits the charge when Gemini fails before answering', async () => {
  const ctx = await setupTest();

  network.use(
    http.post(`${geminiAudioAPIURL}/interactions`, () =>
      HttpResponse.json(ctx.unavailable, { status: 503 }),
    ),
  );

  const reply = await ctx.callUntilAnswered({ audio: ctx.file, question: 'what is this?' });
  const spentMicros = await ctx.readSpentMicros();

  expect([JSON.stringify(reply), spentMicros]).toStrictEqual([
    expect.stringContaining('Gemini answered 503: busy'),
    0,
  ]);
});

test('it keeps the charge when Gemini listens and gives no answer', async () => {
  const ctx = await setupTest();

  network.use(
    http.post(`${geminiAudioAPIURL}/interactions`, () =>
      HttpResponse.json({ status: 'completed', steps: [] }),
    ),
  );

  await ctx.call({ audio: ctx.file, question: 'what is this?' });

  const spentMicros = await ctx.readSpentMicros();

  expect(spentMicros).toBe(4000 + 214 * 50);
});

test('it keeps the Gemini key out of every record, result and error', async () => {
  const ctx = await setupTest();

  network.use(
    http.post(`${geminiAudioAPIURL}/interactions`, (info) => {
      ctx.asked.push({ key: info.request.headers.get('x-goog-api-key'), body: null });

      return HttpResponse.json(ctx.answered);
    }),
  );

  const answered = await ctx.call({ audio: ctx.file, question: 'what does the vocal do?' });

  network.use(
    http.post(`${geminiAudioAPIURL}/interactions`, () =>
      HttpResponse.json(ctx.unavailable, { status: 503 }),
    ),
  );

  const failed = await ctx.callUntilAnswered({ audio: ctx.file, question: 'and the drums?' });
  const stored = await ctx.readStoredText();

  expect({
    sentKeys: ctx.asked.map((request) => request.key),
    shown: JSON.stringify([answered, failed]).includes(ctx.geminiKey),
    stored: stored.includes(ctx.geminiKey),
  }).toStrictEqual({ sentKeys: [ctx.geminiKey], shown: false, stored: false });
});

test('it answers with the stand-in listener under a harness, so a journey needs no key', async () => {
  const part = await startListenPart({
    isHarnessed: true,
    listenSettings: {
      fetch: () => Promise.reject(new Error('the stand-in never reaches the network')),
      apiURL: geminiAudioAPIURL,
      model: 'model-b',
      priceMicrosPerSecond: 50,
      priceMicrosPerCall: 4000,
    },
  });

  const reply = await part.listener.listen({
    bytes: Uint8Array.of(1),
    mediaType: 'audio/mpeg',
    durationSeconds: 214,
    question: 'what does the vocal do?',
    signal: new AbortController().signal,
  });

  expect(reply).toStrictEqual({
    kind: 'answered',
    text: 'Heard the whole file of a 214 second audio/mpeg file. You asked: what does the vocal do?',
    costUSD: 0,
  });
});
