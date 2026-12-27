import { expect, onTestFinished, test } from 'bun:test';
import { startImageAPI } from './start-image-api.ts';

function setupTest() {
  const api = startImageAPI();

  onTestFinished(api.stop);

  return {
    list: () => fetch(new URL('/api/v1/models', api.url)),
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

test.each([
  '/api/v1/image/generate',
  '/api/v1/image/edit',
  '/api/v1/image/multi-edit',
  '/v1/images/generations',
  '/v1/images/edits',
  '/v1beta/interactions',
])('it refuses a request to %s with no key', async (path) => {
  const ctx = setupTest();

  const answer = await ctx.ask(path, {}, '{}');

  expect(answer.status).toBe(401);
});

test('it returns a binary picture for Venice', async () => {
  const ctx = setupTest();

  const reply = await ctx.ask('/api/v1/image/generate', { authorization: 'Bearer orchard' }, '{}');

  expect(reply.headers.get('content-type')).toBe('image/png');

  const bytes = await reply.bytes();

  expect(bytes.slice(0, 4)).toStrictEqual(Uint8Array.of(137, 80, 78, 71));
});

test('it lists the resolutions and prices of a stand-in model', async () => {
  const ctx = setupTest();

  const reply = await ctx.list();
  const models = await reply.text();

  expect(models).toContain('meadow');
  expect(models).toContain('0.055');
});
