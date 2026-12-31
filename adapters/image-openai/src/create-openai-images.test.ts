import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { createOpenAIImages } from './create-openai-images.ts';
import { startStandInAPI } from './test-utils/start-stand-in-api.ts';

function setupTest() {
  const api = startStandInAPI(() => Response.json({ data: [{ b64_json: 'AQID' }] }));

  return { ...api, provider: createOpenAIImages() };
}

test('it draws a new picture, with the key in its header', async () => {
  const ctx = setupTest();

  const reply = await ctx.provider.draw(
    { model: 'model-a', prompt: 'a small cove', size: '1536x1024', source: null, references: [] },
    ctx.context,
  );

  const [request] = ctx.requests;

  expect([
    new URL(request?.url ?? '').pathname,
    request?.headers.get('authorization'),
    JSON.parse(new TextDecoder().decode(request?.body)),
  ]).toStrictEqual([
    '/v1/images/generations',
    'Bearer pear-pear-pear-pear',
    { model: 'model-a', prompt: 'a small cove', size: '1536x1024' },
  ]);

  expect(reply).toStrictEqual({ kind: 'image', bytes: Uint8Array.of(1, 2, 3) });
});

test('it sends the source and then each reference to be edited', async () => {
  const ctx = setupTest();

  await ctx.provider.draw(
    {
      model: 'model-a',
      prompt: 'move the boat',
      size: '1024x1024',
      source: new Uint8Array(3),
      references: [new Uint8Array(5)],
    },
    ctx.context,
  );

  const [request] = ctx.requests;

  invariant(request !== undefined, 'one request arrived');

  const form = await new Response(request.body, {
    headers: { 'content-type': request.headers.get('content-type') ?? '' },
  }).formData();

  const pictures = form
    .getAll('image[]')
    .map((picture) => (picture instanceof File ? [picture.type, picture.size] : null));

  expect([
    new URL(request.url).pathname,
    form.get('model'),
    form.get('prompt'),
    form.get('size'),
    pictures,
  ]).toStrictEqual([
    '/v1/images/edits',
    'model-a',
    'move the boat',
    '1024x1024',
    [
      ['image/png', 3],
      ['image/png', 5],
    ],
  ]);
});

test('it throws what the network throws, so nixie can tell whether the request left', async () => {
  const ctx = setupTest();

  const broken = new Error('the connection broke');

  const drawing = ctx.provider.draw(
    { model: 'model-a', prompt: 'a cove', size: '1024x1024', source: null, references: [] },
    { ...ctx.context, network: { ...ctx.context.network, fetch: () => Promise.reject(broken) } },
  );

  await expect(drawing).rejects.toBe(broken);
});

test('it keeps the identifier and formats of a dated model', async () => {
  const model = 'gpt-image-2.5-sunburst-2026-09-08';
  const api = startStandInAPI(() => Response.json({ data: [{ id: model }] }));

  const models = await createOpenAIImages().listModels(api.context);

  expect(models).toStrictEqual([
    {
      model,
      name: model,
      description: 'Detailed compositions and precise edits',
      generate: true,
      edit: true,
      maxReferences: 4,
      aspectRatios: ['1:1', '3:2', '2:3', '16:9', '9:16', '4:3', '3:4'],
      resolutions: { '1K': 0.06, '2K': 0.12 },
      dollars: { '1024x1024': 0.06, '1536x1024': 0.05, '1024x1536': 0.05 },
    },
  ]);
});

test('it gives the status in place of the models when the list is refused', async () => {
  const api = startStandInAPI(() => Response.json({ error: 'no' }, { status: 403 }));

  const models = await createOpenAIImages().listModels(api.context);

  expect(models).toStrictEqual({ status: 403 });
});

test('it closes the body of a refused model list, and gives the status when the close fails', async () => {
  const api = startStandInAPI(() => Response.json({ data: [] }));
  const cancelled: boolean[] = [];

  const body = new ReadableStream({
    cancel: () => {
      cancelled.push(true);
      throw new Error('the body closed early');
    },
  });

  const network = {
    ...api.context.network,
    fetch: () => Promise.resolve(new Response(body, { status: 403 })),
  };

  const models = await createOpenAIImages().listModels({ ...api.context, network });

  expect({ models, cancelled }).toStrictEqual({ models: { status: 403 }, cancelled: [true] });
});
