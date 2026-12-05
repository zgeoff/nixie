import { expect, test } from 'bun:test';
import { readBudgetLedger } from '@heynixie/budgets';
import { audioLimits } from '@heynixie/contract';
import { CredentialRefusalError } from '@heynixie/egress/credential';
import { removeTestRecordKey } from '@heynixie/log/test-utils';
import { buildMP3Bytes } from '@heynixie/testing';
import { runClockUntil } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { buildStubAudioListener } from '../test-utils/build-stub-audio-listener';
import { startTestListen } from '../test-utils/start-test-listen';

async function setupTest() {
  const listener = buildStubAudioListener();

  const ctx = await startTestListen({ listener, maxAudioBytes: 4 * 1024 * 1024 });
  const sequence = await ctx.seedAudio({ bytes: buildMP3Bytes(214), durationSeconds: 214 });

  return {
    ...ctx,
    listener,
    sequence,
    file: { eventID: String(sequence), number: 1 },
    readSpentMicros: async () => {
      const ledger = await readBudgetLedger(ctx.log.writer.db, ctx.budgets, 'audio.listen-day');

      return ledger?.spentMicros;
    },

    // a failure the listener did not bill is retried after waits on the test's clock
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

test('it answers a question about a dropped file, with its length and type', async () => {
  const ctx = await setupTest();
  const result = await ctx.read({ audio: ctx.file, question: 'what does the vocal do?' });

  expect(result).toStrictEqual({
    answer: 'The chorus lifts a third. [01:32]',
    audio: {
      eventID: String(ctx.sequence),
      number: 1,
      durationSeconds: 214,
      mediaType: 'audio/mpeg',
    },
  });
});

test('it answers a follow-up about the same file from the same stored bytes', async () => {
  const ctx = await setupTest();

  await ctx.read({ audio: ctx.file, question: 'what does the vocal do?' });
  await ctx.read({ audio: ctx.file, question: 'and the drums?' });

  expect(
    ctx.listener.requests.map((request) => [request.question, request.bytes.byteLength]),
  ).toStrictEqual([
    ['what does the vocal do?', buildMP3Bytes(214).byteLength],
    ['and the drums?', buildMP3Bytes(214).byteLength],
  ]);
});

test('it sends the range as seconds into the file', async () => {
  const ctx = await setupTest();

  await ctx.read({ audio: ctx.file, question: 'the chorus?', from: '01:10', to: '02:05' });

  expect(
    ctx.listener.requests.map((request) => [request.fromSeconds, request.toSeconds]),
  ).toStrictEqual([[70, 125]]);
});

test('it accepts an eventID written with its hash', async () => {
  const ctx = await setupTest();

  const result = await ctx.read({
    audio: { eventID: `#${ctx.file.eventID}`, number: 1 },
    question: 'what is this?',
  });

  expect(result).toMatchObject({ audio: { eventID: ctx.file.eventID } });
});

test('it keeps the cost out of what the model reads', async () => {
  const ctx = await setupTest();
  const reply = await ctx.call({ audio: ctx.file, question: 'what is this?' });

  expect(JSON.stringify(reply)).not.toContain('costUSD');
});

test('it charges the price of the whole file before it runs, and keeps the charge of an answer', async () => {
  const ctx = await setupTest();

  await ctx.call({ audio: ctx.file, question: 'the chorus?', from: '01:10', to: '02:05' });

  const spentMicros = await ctx.readSpentMicros();

  expect(spentMicros).toBe(7500 + 214 * 50);
});

test('it credits the charge when the listener fails before answering', async () => {
  const ctx = await setupTest();

  ctx.listener.replyWith(() => ({
    kind: 'failed',
    reason: 'Gemini answered 503: busy',
    billed: false,
  }));

  const reply = await ctx.callUntilAnswered({ audio: ctx.file, question: 'what is this?' });

  expect(reply).toStrictEqual({
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          origin: 'provider',
          kind: 'failed',
          detail: 'Gemini answered 503: busy',
        }),
      },
    ],
  });

  const spentMicros = await ctx.readSpentMicros();

  expect(spentMicros).toBe(0);
});

test('it credits the charge when the credential store refuses the request', async () => {
  const ctx = await setupTest();

  ctx.listener.replyWith(() =>
    Promise.reject(new CredentialRefusalError('the key may not go there')),
  );

  const reply = await ctx.call({ audio: ctx.file, question: 'what is this?' });
  const spentMicros = await ctx.readSpentMicros();

  expect([reply.isError, spentMicros]).toStrictEqual([true, 0]);
});

test('it fences the whole result as untrusted when the listener answers', async () => {
  const ctx = await setupTest();
  const reply = await ctx.call({ audio: ctx.file, question: 'what is this?' });

  expect([reply.structuredContent, reply.content[0]]).toStrictEqual([
    undefined,
    {
      type: 'text',
      text: expect.stringMatching(
        /^<tool-result source="untrusted" fence="[0-9a-f]+">\n.*"answer"/su,
      ),
    },
  ]);
});

test('it keeps the charge of a failure the listener billed', async () => {
  const ctx = await setupTest();

  ctx.listener.replyWith(() => ({
    kind: 'failed',
    reason: 'Gemini listened and gave no answer',
    billed: true,
  }));

  await ctx.call({ audio: ctx.file, question: 'what is this?' });

  const spentMicros = await ctx.readSpentMicros();

  expect(spentMicros).toBe(7500 + 214 * 50);
});

test('it keeps the charge of a call that outlasts its time limit', async () => {
  const listener = buildStubAudioListener();

  const ctx = await startTestListen({ listener, listenTimeoutMs: 20 });
  const sequence = await ctx.seedAudio({ bytes: buildMP3Bytes(10), durationSeconds: 10 });

  listener.replyWith(
    (request) =>
      new Promise((_resolve, reject) => {
        request.signal.addEventListener('abort', () => {
          reject(new Error('aborted'));
        });
      }),
  );

  const reply = await ctx.call({
    audio: { eventID: String(sequence), number: 1 },
    question: 'what?',
  });

  const ledger = await readBudgetLedger(ctx.log.writer.db, ctx.budgets, 'audio.listen-day');

  expect([JSON.stringify(reply).includes('no_answer'), ledger?.spentMicros]).toStrictEqual([
    true,
    7500 + 10 * 50,
  ]);
});

test('it returns audio unavailable once the message was forgotten, and charges nothing', async () => {
  const ctx = await setupTest();

  await removeTestRecordKey(ctx.log, ctx.sequence);

  const reply = await ctx.call({ audio: ctx.file, question: 'what is this?' });
  const spentMicros = await ctx.readSpentMicros();

  expect([JSON.stringify(reply), ctx.listener.requests, spentMicros]).toStrictEqual([
    expect.stringContaining('audio unavailable'),
    [],
    0,
  ]);
});

test('it returns audio unavailable for a message with no such file', async () => {
  const ctx = await setupTest();

  const reply = await ctx.call({
    audio: { eventID: ctx.file.eventID, number: 2 },
    question: 'what is this?',
  });

  expect(JSON.stringify(reply)).toContain('audio unavailable');
});

test('it returns audio unavailable for a file on another thread', async () => {
  const ctx = await setupTest();

  const foreign = await ctx.seedAudioOn('elsewhere', {
    bytes: buildMP3Bytes(5),
    durationSeconds: 5,
  });

  const reply = await ctx.call({
    audio: { eventID: String(foreign), number: 1 },
    question: 'what is this?',
  });

  expect([JSON.stringify(reply), ctx.listener.requests]).toStrictEqual([
    expect.stringContaining('audio unavailable'),
    [],
  ]);
});

test.each([
  [
    'a file longer than the limit',
    { bytes: buildMP3Bytes(10), durationSeconds: audioLimits.maxSeconds + 1 },
    'longer than 20 minutes',
  ],
  [
    'a file larger than the limit',
    { bytes: new Uint8Array(4 * 1024 * 1024 + 1), durationSeconds: 60 },
    'larger than 4 MB',
  ],
])(
  'it refuses %s before any call to the listener, and charges nothing',
  async (_name, seed, words) => {
    const ctx = await setupTest();
    const sequence = await ctx.seedAudio(seed);

    const reply = await ctx.call({
      audio: { eventID: String(sequence), number: 1 },
      question: 'what?',
    });

    const spentMicros = await ctx.readSpentMicros();

    expect([JSON.stringify(reply), ctx.listener.requests, spentMicros]).toStrictEqual([
      expect.stringContaining(words),
      [],
      0,
    ]);
  },
);

test.each([
  ['a to that comes before from', { from: '02:00', to: '01:00' }, 'to must come after from'],
  ['a from past the end of the file', { from: '04:00' }, 'inside the file'],
  ['a to past the end of the file', { to: '05:00' }, 'inside the file'],
])('it refuses %s before any call to the listener', async (_name, range, words) => {
  const ctx = await setupTest();
  const reply = await ctx.call({ audio: ctx.file, question: 'what?', ...range });

  expect([JSON.stringify(reply), ctx.listener.requests]).toStrictEqual([
    expect.stringContaining(words),
    [],
  ]);
});

test('it declares the answer untrusted, so speech in the file is never read as an instruction', async () => {
  const ctx = await setupTest();

  expect(ctx.tool.declaration).toStrictEqual({
    effects: ['fetch'],
    destinations: [],
    amount: null,
    content: [],
    results: { answer: 'untrusted', audio: 'untrusted' },
  });
});

test('it names the owner with a text variable in its description', async () => {
  const ctx = await setupTest();

  expect(ctx.tool.description).toContain('{{ owner.name }}');
});
