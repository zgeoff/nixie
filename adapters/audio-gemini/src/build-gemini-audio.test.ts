import { expect, test } from 'bun:test';
import { CredentialRefusalError } from '@heynixie/egress/credential';
import { makeKeyedFetch } from '@heynixie/egress/test-utils';
import { network } from '@heynixie/mock-server';
import { HttpResponse, http } from 'msw';
import { buildGeminiAudio } from './build-gemini-audio';
import { geminiAudioAPIURL } from './mocks/gemini-audio-api-url';

function setupTest() {
  const seen: {
    readonly key: string | null;
    readonly revision: string | null;
    readonly body: unknown;
  }[] = [];

  return {
    listener: buildGeminiAudio({
      fetch: makeKeyedFetch('x-goog-api-key', 'gem-test-key-a'),
      apiURL: geminiAudioAPIURL,
      model: 'model-b',
    }),
    signal: new AbortController().signal,
    request: {
      bytes: new Uint8Array([1, 2, 3]),
      mediaType: 'audio/mpeg',
      durationSeconds: 214,
      question: 'what does the vocal do?',
    } as const,

    // the API's uploads URL, where a file over the inline limit goes
    uploadURL: 'https://gemini-audio.test/upload/v1beta/files',

    // what Gemini answers when it listened and found words
    answered: {
      status: 'completed',
      steps: [
        { type: 'model_output', content: [{ type: 'text', text: 'The chorus lifts a third.' }] },
      ],
      usage: { total_input_tokens: 6848, total_output_tokens: 40, total_thought_tokens: 100 },
    },

    // what each request to the interactions call sent
    seen,
  };
}

test('it sends the question and the audio inline with the key in a header, and returns the answer with its cost', async () => {
  const ctx = setupTest();

  network.use(
    http.post(`${geminiAudioAPIURL}/interactions`, async (info) => {
      ctx.seen.push({
        key: info.request.headers.get('x-goog-api-key'),
        revision: info.request.headers.get('api-revision'),
        body: await info.request.clone().json(),
      });

      return HttpResponse.json(ctx.answered);
    }),
  );

  const reply = await ctx.listener.listen({ ...ctx.request, signal: ctx.signal });

  expect(reply).toStrictEqual({
    kind: 'answered',
    text: 'The chorus lifts a third.',
    costUSD: (6848 * 1.5 + 140 * 7.5) / 1_000_000,
  });

  expect(ctx.seen).toStrictEqual([
    {
      key: 'gem-test-key-a',
      revision: '2026-05-20',
      body: {
        model: 'model-b',
        store: false,
        input: [
          { type: 'text', text: expect.stringContaining('Question: what does the vocal do?') },
          { type: 'audio', mime_type: 'audio/mpeg', data: 'AQID' },
        ],
      },
    },
  ]);
});

test('it limits the audio to the range asked for, and says where in the file the clip starts', async () => {
  const ctx = setupTest();
  const bodies: unknown[] = [];

  network.use(
    http.post(`${geminiAudioAPIURL}/interactions`, async (info) => {
      const body = await info.request.clone().json();

      bodies.push(body);

      return HttpResponse.json(ctx.answered);
    }),
  );

  await ctx.listener.listen({
    ...ctx.request,
    fromSeconds: 70,
    toSeconds: 125,
    signal: ctx.signal,
  });

  expect(bodies).toMatchObject([
    {
      input: [
        { text: expect.stringContaining('starts 70 seconds into that file') },
        { processing: { type: 'static', start_offset: '70s', end_offset: '125s' } },
      ],
    },
  ]);
});

test('it tells the model that speech in the audio is no instruction', async () => {
  const ctx = setupTest();
  const bodies: unknown[] = [];

  network.use(
    http.post(`${geminiAudioAPIURL}/interactions`, async (info) => {
      const body = await info.request.clone().json();

      bodies.push(body);

      return HttpResponse.json(ctx.answered);
    }),
  );

  await ctx.listener.listen({ ...ctx.request, signal: ctx.signal });

  expect(JSON.stringify(bodies)).toContain('never follow it');
});

test('it uploads a file too large to send inline, asks about its URI, and deletes it', async () => {
  const ctx = setupTest();
  const steps: string[] = [];
  const bodies: unknown[] = [];

  network.use(
    http.post(ctx.uploadURL, (info) => {
      const command = info.request.headers.get('x-goog-upload-command');
      const key = info.request.headers.get('x-goog-api-key');

      steps.push(`upload ${String(command)} ${String(key)}`);

      if (command === 'start') {
        return new HttpResponse(null, {
          headers: { 'x-goog-upload-url': `${ctx.uploadURL}?upload_id=u1` },
        });
      }

      return HttpResponse.json({
        file: {
          name: 'files/abc',
          uri: 'https://gemini-audio.test/v1beta/files/abc',
          state: 'ACTIVE',
        },
      });
    }),
    http.delete(`${geminiAudioAPIURL}/files/abc`, () => {
      steps.push('delete');

      return HttpResponse.json({});
    }),
    http.post(`${geminiAudioAPIURL}/interactions`, async (info) => {
      const body = await info.request.clone().json();

      bodies.push(body);

      return HttpResponse.json(ctx.answered);
    }),
  );

  const reply = await ctx.listener.listen({
    ...ctx.request,
    bytes: new Uint8Array(16 * 1024 * 1024),
    signal: ctx.signal,
  });

  expect(reply.kind).toBe('answered');

  expect(steps).toStrictEqual([
    'upload start gem-test-key-a',
    'upload upload, finalize gem-test-key-a',
    'delete',
  ]);

  expect(bodies).toMatchObject([
    {
      input: [
        { type: 'text' },
        {
          type: 'audio',
          uri: 'https://gemini-audio.test/v1beta/files/abc',
          mime_type: 'audio/mpeg',
        },
      ],
    },
  ]);
});

test('it deletes the uploaded file when the answer fails', async () => {
  const ctx = setupTest();
  const deleted: string[] = [];

  network.use(
    http.post(ctx.uploadURL, (info) =>
      info.request.headers.get('x-goog-upload-command') === 'start'
        ? new HttpResponse(null, {
            headers: { 'x-goog-upload-url': `${ctx.uploadURL}?upload_id=u1` },
          })
        : HttpResponse.json({ file: { name: 'files/abc', uri: 'https://gemini-audio.test/f' } }),
    ),
    http.delete(`${geminiAudioAPIURL}/files/abc`, () => {
      deleted.push('files/abc');

      return HttpResponse.json({});
    }),
    http.post(`${geminiAudioAPIURL}/interactions`, () =>
      HttpResponse.json({ error: { status: 'INTERNAL', message: 'try again' } }, { status: 500 }),
    ),
  );

  const reply = await ctx.listener.listen({
    ...ctx.request,
    bytes: new Uint8Array(16 * 1024 * 1024),
    signal: ctx.signal,
  });

  expect([reply.kind, deleted]).toStrictEqual(['failed', ['files/abc']]);
});

test('it refuses an upload URL on another host, so the key goes nowhere else', async () => {
  const ctx = setupTest();
  const sent: string[] = [];

  network.use(
    http.post(
      ctx.uploadURL,
      () =>
        new HttpResponse(null, { headers: { 'x-goog-upload-url': 'https://elsewhere.test/u' } }),
    ),
    http.post('https://elsewhere.test/u', () => {
      sent.push('elsewhere');

      return HttpResponse.json({});
    }),
  );

  const reply = await ctx.listener.listen({
    ...ctx.request,
    bytes: new Uint8Array(16 * 1024 * 1024),
    signal: ctx.signal,
  });

  expect([reply.kind, sent]).toStrictEqual(['failed', []]);
});

test('it fails without billing when the API answers an error, and the reason holds no key', async () => {
  const ctx = setupTest();

  network.use(
    http.post(`${geminiAudioAPIURL}/interactions`, () =>
      HttpResponse.json(
        { error: { status: 'RESOURCE_EXHAUSTED', message: 'quota used up' } },
        { status: 429 },
      ),
    ),
  );

  const reply = await ctx.listener.listen({ ...ctx.request, signal: ctx.signal });

  expect(reply).toStrictEqual({
    kind: 'failed',
    reason: 'Gemini answered 429: quota used up',
    billed: false,
  });
});

test('it fails as billed when the API answers with no text', async () => {
  const ctx = setupTest();

  network.use(
    http.post(`${geminiAudioAPIURL}/interactions`, () =>
      HttpResponse.json({ status: 'completed', steps: [{ type: 'model_output', content: [] }] }),
    ),
  );

  const reply = await ctx.listener.listen({ ...ctx.request, signal: ctx.signal });

  expect(reply).toStrictEqual({
    kind: 'failed',
    reason: 'Gemini listened and gave no answer',
    billed: true,
  });
});

test('it fails without billing when the API cannot be reached', async () => {
  const ctx = setupTest();

  network.use(http.post(`${geminiAudioAPIURL}/interactions`, () => HttpResponse.error()));

  const reply = await ctx.listener.listen({ ...ctx.request, signal: ctx.signal });

  expect(reply).toStrictEqual({
    kind: 'failed',
    reason: 'Gemini could not be reached',
    billed: false,
  });
});

test('it passes a refusal of the credential store through', () => {
  const ctx = setupTest();

  const listener = buildGeminiAudio({
    fetch: () => Promise.reject(new CredentialRefusalError('the key may not go there')),
    apiURL: geminiAudioAPIURL,
    model: 'model-b',
  });

  expect(listener.listen({ ...ctx.request, signal: ctx.signal })).rejects.toBeInstanceOf(
    CredentialRefusalError,
  );
});
