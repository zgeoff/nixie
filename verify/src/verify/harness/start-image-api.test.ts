import { expect, onTestFinished, test } from 'bun:test';
import { startStandInGemini } from '@heynixie/listener-gemini/test-utils';
import { startImageAPI } from './start-image-api.ts';

function setupTest() {
  const api = startImageAPI();

  onTestFinished(api.stop);

  return {
    ask: (path: string, headers: Record<string, string>, body: string) =>
      fetch(new URL(path, api.url), { method: 'POST', headers, body }),
  };
}

test('it answers a drawing and an edit with 2 different pictures', async () => {
  const ctx = setupTest();
  const key = { authorization: 'Bearer pear' };

  const drawn = await ctx.ask('/v1/images/generations', key, '{}');
  const edited = await ctx.ask('/v1/images/edits', key, '{}');
  const drawnText = await drawn.text();
  const editedText = await edited.text();

  expect(drawnText).toContain('b64_json');
  expect(editedText).toContain('b64_json');
  expect(editedText).not.toBe(drawnText);
});

test("it answers in the form of Google's API at its path", async () => {
  const ctx = setupTest();

  const answer = await ctx.ask('/v1beta/interactions', { 'x-goog-api-key': 'plum' }, '{}');
  const body: unknown = await answer.json();

  expect(body).toStrictEqual({
    steps: [{ type: 'model_output', content: [{ type: 'image', data: expect.any(String) }] }],
  });
});

test('it answers Google with another picture once the request brings one', async () => {
  const ctx = setupTest();
  const key = { 'x-goog-api-key': 'plum' };
  const asked = '{"response_format":{"type":"image","mime_type":"image/jpeg"}}';
  const sent = '{"input":[{"type":"image","mime_type":"image/png","data":"AA=="}]}';

  const drawn = await ctx.ask('/v1beta/interactions', key, asked);
  const edited = await ctx.ask('/v1beta/interactions', key, sent);
  const drawnText = await drawn.text();
  const editedText = await edited.text();

  expect(editedText).not.toBe(drawnText);
});

test.each(['/v1/images/generations', '/v1/images/edits', '/v1beta/interactions'])(
  'it refuses a request to %s with no key',
  async (path) => {
    const ctx = setupTest();

    const answer = await ctx.ask(path, {}, '{}');

    expect(answer.status).toBe(401);
  },
);

test('it passes a request that asks for no picture on to the other stand-in for Google', async () => {
  const listener = startStandInGemini();

  onTestFinished(listener.stop);

  const api = startImageAPI(new URL(listener.url).origin);

  onTestFinished(api.stop);

  const answer = await fetch(new URL('/v1beta/interactions', api.url), {
    method: 'POST',
    headers: { 'x-goog-api-key': 'plum' },
    body: JSON.stringify({
      model: 'plum-1',
      input: [
        { type: 'text', text: 'What is heard?' },
        { type: 'audio', mime_type: 'audio/ogg', data: 'AA==' },
      ],
    }),
  });

  const text = await answer.text();

  expect(text).toContain('A door creaks twice.');
});
