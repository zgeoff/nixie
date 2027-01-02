import { expect, onTestFinished, test } from 'bun:test';
import { startStandInGemini } from '@heynixie/inference-gemini/test-utils';
import { startGeminiAPI } from './start-gemini-api.ts';
import { startImageAPI } from './start-image-api.ts';

function setupTest() {
  const images = startImageAPI();
  const listener = startStandInGemini();
  const api = startGeminiAPI({ pictures: images.url, recordings: listener.url });

  onTestFinished(async () => {
    await api.stop();
    await images.stop();
    await listener.stop();
  });

  return {
    listener,
    list: () => fetch(new URL('/v1beta/models?pageSize=1000', api.url)),
    ask: (path: string, body: unknown) =>
      fetch(new URL(path, api.url), {
        method: 'POST',
        headers: { 'x-goog-api-key': 'pear' },
        body: JSON.stringify(body),
      }),
  };
}

test('it reads image models without sending a catalogue request to the listener', async () => {
  const ctx = setupTest();

  const response = await ctx.list();
  const list: unknown = await response.json();

  expect(list).toStrictEqual({ models: [{ name: 'models/gemini-nano-banana-3' }] });
  expect(ctx.listener.requests).toStrictEqual([]);
});

test('it draws a picture for a request with no sound, and answers a question about a sound', async () => {
  const ctx = setupTest();

  const drawn = await ctx.ask('/v1beta/interactions', { model: 'paint', input: 'a fern' });

  const heard = await ctx.ask('/v1beta/interactions', {
    model: 'ear',
    input: [
      { type: 'text', text: 'What creaks?' },
      { type: 'audio', mime_type: 'audio/wav', data: 'AAAA' },
    ],
  });

  const answers = { drawn: await drawn.json(), heard: await heard.json() };

  expect({ answers, questions: ctx.listener.questions.length }).toMatchObject({
    answers: {
      drawn: { steps: [{ content: [{ type: 'image' }] }] },
      heard: { steps: [{ type: 'thought' }, { content: [{ text: 'A door creaks twice.' }] }] },
    },
    questions: 1,
  });
});

test('it sends an upload to the stand-in that listens, and names an address at Gemini for the file', async () => {
  const ctx = setupTest();

  const begun = await ctx.ask('/upload/v1beta/files', {});

  expect({
    address: begun.headers.get('x-goog-upload-url'),
    requests: ctx.listener.requests.map((request) => request.path),
  }).toStrictEqual({
    address: 'https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=fern',
    requests: ['/upload/v1beta/files'],
  });
});
