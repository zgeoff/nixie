import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { createVeniceImages } from './create-venice-images.ts';
import { startStandInAPI } from './test-utils/start-stand-in-api.ts';

function setupTest() {
  const api = startStandInAPI(
    () => new Response(Uint8Array.of(1, 2), { headers: { 'content-type': 'image/png' } }),
  );

  return { ...api, provider: createVeniceImages() };
}

test('it requests a binary picture at the model aspect ratio', async () => {
  const ctx = setupTest();

  const reply = await ctx.provider.draw(
    { model: 'qwen-image', size: '1536x1024', prompt: 'lake', source: null, references: [] },
    ctx.context,
  );

  const [request] = ctx.requests;

  expect(JSON.parse(new TextDecoder().decode(request?.body))).toStrictEqual({
    model: 'qwen-image',
    prompt: 'lake',
    aspect_ratio: '3:2',
    return_binary: true,
    format: 'png',
  });

  expect(reply).toStrictEqual({ kind: 'image', bytes: Uint8Array.of(1, 2) });
});

test('it sends the edit source first, then each reference with the multi-edit model ID', async () => {
  const ctx = setupTest();

  await ctx.provider.draw(
    {
      model: 'firered-image-edit',
      size: '1024x1024',
      prompt: 'clouds',
      source: new Uint8Array(2),
      references: [new Uint8Array(4)],
    },
    ctx.context,
  );

  const [request] = ctx.requests;

  invariant(request !== undefined, 'one request arrived');

  const form = await new Response(request.body, {
    headers: { 'content-type': request.headers.get('content-type') ?? '' },
  }).formData();

  expect([
    new URL(request.url).pathname,
    form.get('modelId'),
    form.getAll('images').map((file) => (file instanceof File ? file.size : null)),
  ]).toStrictEqual(['/api/v1/image/multi-edit', 'firered-image-edit', [2, 4]]);
});

test.each([true, false])(
  'it accounts for a refusal with credits_refunded set to %s',
  async (refunded) => {
    const api = startStandInAPI(() =>
      Response.json({ error: 'declined', credits_refunded: refunded }, { status: 422 }),
    );

    const reply = await createVeniceImages().draw(
      { model: 'orchard', size: '1024x1024', prompt: 'branches', source: null, references: [] },
      api.context,
    );

    expect(reply).toStrictEqual({ kind: 'refused', message: 'declined', isBilled: !refunded });
  },
);

test('it requests an exact canvas within the provider limit for a portrait', async () => {
  const ctx = setupTest();

  await ctx.provider.draw(
    { model: 'z-image-turbo', size: '1024x1536', prompt: 'a pine', source: null, references: [] },
    ctx.context,
  );

  const [request] = ctx.requests;

  expect(JSON.parse(new TextDecoder().decode(request?.body))).toStrictEqual({
    model: 'z-image-turbo',
    prompt: 'a pine',
    width: 768,
    height: 1152,
    format: 'png',
    return_binary: true,
  });
});

test('it passes through the wait on a busy provider', async () => {
  const api = startStandInAPI(
    () => new Response('busy', { status: 429, headers: { 'retry-after': '3' } }),
  );

  const reply = await createVeniceImages().draw(
    { model: 'orchard', size: '1024x1024', prompt: 'a quince', source: null, references: [] },
    api.context,
  );

  expect(reply).toMatchObject({ kind: 'rate-limited', retryAfterMs: 3000 });
});
