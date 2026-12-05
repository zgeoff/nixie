import { expect, onTestFinished, test } from 'bun:test';
import { buildTestClient, createDeviceSession, startTestAPI } from '@heynixie/api/test-utils';
import { geminiAudioAPI } from '@heynixie/audio-gemini';
import { geminiAudioAPIURL } from '@heynixie/audio-gemini/mocks';
import { readBudgetLedger } from '@heynixie/budgets';
import { startTestListen } from '@heynixie/connectors/test-utils';
import { createTestCredentials } from '@heynixie/credentials/test-utils';
import { readRecords } from '@heynixie/log/records';
import { startLineLog } from '@heynixie/logger';
import { network } from '@heynixie/mock-server';
import { createConversationTask } from '@heynixie/tasks/task';
import { buildMP3Bytes } from '@heynixie/testing';
import { createFakeClock, runClockUntil } from '@zgeoff/testing/clock';
import { HttpResponse, http } from 'msw';
import invariant from 'tiny-invariant';
import { createListenSettings } from '../server/create-listen-settings';
import { startListenPart } from './start-listen-part';

// The listen tool behind the real tool endpoint, the listener that the listen part builds from the
// settings that the server derives from a config and a credential store, a fake Gemini API on the
// test network, and a conversation whose message holds the dropped song, sent through the API.
async function setupTest() {
  const geminiKey = 'gem-live-key-4f9c2b7a';
  const lines: string[] = [];

  const lineLog = await startLineLog((line) => {
    lines.push(line);
  });

  onTestFinished(lineLog.stop);

  const credentials = await createTestCredentials(
    { connector_credentials: { listen: geminiKey } },
    { transport: (url, init) => fetch(url, init) },
  );

  const clock = createFakeClock({ startMs: Date.parse('2026-12-01T08:00:00.000Z') });

  const api = await startTestAPI(undefined, { features: ['listen'], writerClock: clock });

  await createConversationTask(api.context);

  const laptop = await createDeviceSession(api.context, 'laptop');

  const client = buildTestClient(api.url, laptop.token);
  const song = buildMP3Bytes(214);

  const sent = await client.conversation.send({
    clientMessageId: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60',
    thread: 'conversation',
    text: 'What does the vocal do?',
    spans: [],
    audio: [new File([song], 'song.mp3', { type: 'audio/mpeg' })],
  });

  const startListening = async (apiURL: string) => {
    const settings = createListenSettings(
      { credential: 'deployment:listen', api_url: apiURL },
      credentials,
    );

    invariant(settings !== null, 'the config has a listen section');

    const part = await startListenPart({ isHarnessed: false, listenSettings: settings });

    const listen = await startTestListen({
      listener: part.listener,
      log: api.context.log,
      clock,
      priceMicrosPerCall: settings.priceMicrosPerCall,
      readOwnValues: () => credentials.ownValues.read({ minChars: 1 }),
    });

    return {
      ...listen,
      readSpentMicros: async () => {
        const ledger = await readBudgetLedger(
          listen.log.writer.db,
          listen.budgets,
          'audio.listen-day',
        );

        return ledger?.spentMicros;
      },

      // a failure that billed nothing is retried after waits on the test's clock, and the real
      // network answers each attempt in between
      callUntilAnswered: async (input: Parameters<typeof listen.call>[0]) => {
        const replies: Awaited<ReturnType<typeof listen.call>>[] = [];

        const answered = (async () => {
          const reply = await listen.call(input);

          replies.push(reply);
        })();

        await runClockUntil(listen.clock, () => replies.length === 1, { maxMs: 3_600_000 });
        await answered;

        const [reply] = replies;

        invariant(reply !== undefined, 'the call answered');

        return reply;
      },
    };
  };

  const listening = await startListening(geminiAudioAPIURL);

  const asked: { readonly key: string | null; readonly body: unknown }[] = [];

  return {
    ...listening,
    startListening,
    client,
    runner: api.runner,
    geminiKey,
    song,
    sequence: sent.sequence,
    file: { eventID: String(sent.sequence), number: 1 },

    // what each request to Gemini sent
    asked,

    // every line that nixie logged
    lines,

    answered: {
      status: 'completed',
      steps: [
        { type: 'model_output', content: [{ type: 'text', text: 'The chorus lifts a third.' }] },
      ],
      usage: { total_input_tokens: 6848, total_output_tokens: 40 },
    },
    unavailable: { error: { status: 'UNAVAILABLE', message: 'busy' } },
    readStoredText: async () => {
      const records = await readRecords(listening.log, { afterSequence: 0 });

      return JSON.stringify(records);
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

  await ctx.client.conversation.forget({
    clientActionID: '4c9e2a71-5b3d-4f8e-a06c-1d7b3e9f2a58',
    thread: 'conversation',
    sequence: ctx.sequence,
  });

  await ctx.runner.finishOpen();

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

  expect(spentMicros).toBe(geminiAudioAPI.callMicros + 214 * 50);
});

test('it reserves at least what Gemini bills for the longest answer to a short clip', async () => {
  const ctx = await setupTest();
  const clip = await ctx.seedAudio({ bytes: buildMP3Bytes(1), durationSeconds: 1 });

  network.use(
    http.post(`${geminiAudioAPIURL}/interactions`, () =>
      HttpResponse.json({
        ...ctx.answered,
        usage: { total_input_tokens: 500, total_output_tokens: 500 },
      }),
    ),
  );

  await ctx.call({ audio: { eventID: String(clip), number: 1 }, question: 'what is this?' });

  const spentMicros = await ctx.readSpentMicros();
  const stored = await ctx.readStoredText();

  const billedUSD = Number(/"costUSD":(?<cost>[0-9.e-]+)/u.exec(stored)?.groups?.['cost']);

  expect(billedUSD * 1_000_000).toBeLessThanOrEqual(spentMicros ?? 0);
});

test('it reserves at least what Gemini bills when the reply counts more input tokens than the audio and a short question', async () => {
  const ctx = await setupTest();
  const clip = await ctx.seedAudio({ bytes: buildMP3Bytes(1), durationSeconds: 1 });

  network.use(
    http.post(`${geminiAudioAPIURL}/interactions`, () =>
      HttpResponse.json({
        ...ctx.answered,
        usage: { total_input_tokens: 2600, total_output_tokens: 500 },
      }),
    ),
  );

  await ctx.call({ audio: { eventID: String(clip), number: 1 }, question: 'what is this?' });

  const spentMicros = await ctx.readSpentMicros();
  const stored = await ctx.readStoredText();

  const billedUSD = Number(/"costUSD":(?<cost>[0-9.e-]+)/u.exec(stored)?.groups?.['cost']);

  expect(billedUSD * 1_000_000).toBeLessThanOrEqual(spentMicros ?? 0);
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

  expect(spentMicros).toBe(geminiAudioAPI.callMicros + 214 * 50);
});

test('it keeps the Gemini key out of every record, result, error and log line', async () => {
  const ctx = await setupTest();

  network.use(
    http.post(`${geminiAudioAPIURL}/interactions`, (info) => {
      ctx.asked.push({ key: info.request.headers.get('x-goog-api-key'), body: null });

      return HttpResponse.json(ctx.answered);
    }),
  );

  const answered = await ctx.call({ audio: ctx.file, question: 'what does the vocal do?' });

  network.use(
    http.post(`${geminiAudioAPIURL}/interactions`, (info) =>
      HttpResponse.json(
        {
          error: {
            status: 'UNAVAILABLE',
            message: `busy, key ${info.request.headers.get('x-goog-api-key')} refused`,
          },
        },
        { status: 503 },
      ),
    ),
  );

  const failed = await ctx.callUntilAnswered({ audio: ctx.file, question: 'and the drums?' });
  const stored = await ctx.readStoredText();

  expect({
    sentKeys: ctx.asked.map((request) => request.key),
    shown: JSON.stringify([answered, failed]).includes(ctx.geminiKey),
    stored: stored.includes(ctx.geminiKey),
    logged: ctx.lines.join('\n').includes(ctx.geminiKey),
  }).toStrictEqual({ sentKeys: [ctx.geminiKey], shown: false, stored: false, logged: false });
});

test('it credits the whole charge and calls no Gemini API when the credential store refuses the request', async () => {
  const ctx = await setupTest();
  const refusing = await ctx.startListening('https://robin@gemini-audio.test/v1beta');

  network.use(
    http.post(`${geminiAudioAPIURL}/interactions`, async (info) => {
      ctx.asked.push({ key: null, body: await info.request.clone().json() });

      return HttpResponse.json(ctx.answered);
    }),
  );

  const reply = await refusing.call({ audio: ctx.file, question: 'what is this?' });
  const spentMicros = await refusing.readSpentMicros();

  expect([reply.isError, ctx.asked, spentMicros]).toStrictEqual([true, [], 0]);
});

test('it answers with the stand-in listener under a harness, so a journey needs no key', async () => {
  const part = await startListenPart({
    isHarnessed: true,
    listenSettings: {
      fetch: () => Promise.reject(new Error('the stand-in never reaches the network')),
      apiURL: geminiAudioAPIURL,
      model: 'model-b',
      priceMicrosPerSecond: 50,
      priceMicrosPerCall: 7500,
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
