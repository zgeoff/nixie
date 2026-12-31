import { expect, test } from 'bun:test';
import { createGeminiImages } from './create-gemini-images.ts';
import { startStandInAPI } from './test-utils/start-stand-in-api.ts';

function setupTest() {
  const api = startStandInAPI(() =>
    Response.json({
      steps: [{ type: 'model_output', content: [{ type: 'image', data: 'AQID' }] }],
    }),
  );

  return { ...api, provider: createGeminiImages() };
}

test('it sends the prompt, the source and each reference in order, with the key and the API revision in headers', async () => {
  const ctx = setupTest();

  const reply = await ctx.provider.draw(
    {
      model: 'model-a',
      prompt: 'move the boat',
      size: '1536x1024',
      source: Uint8Array.of(1),
      references: [Uint8Array.of(2)],
    },
    ctx.context,
  );

  const [request] = ctx.requests;

  expect([
    new URL(request?.url ?? '').pathname,
    request?.headers.get('x-goog-api-key'),
    request?.headers.get('api-revision'),
    JSON.parse(new TextDecoder().decode(request?.body)),
  ]).toStrictEqual([
    '/v1beta/interactions',
    'pear-pear-pear-pear',
    '2026-05-20',
    {
      model: 'model-a',
      input: [
        { type: 'text', text: 'move the boat' },
        { type: 'image', mime_type: 'image/png', data: 'AQ==' },
        { type: 'image', mime_type: 'image/png', data: 'Ag==' },
      ],
      response_format: {
        type: 'image',
        mime_type: 'image/jpeg',
        aspect_ratio: '3:2',
        image_size: '1K',
      },
    },
  ]);

  expect(reply).toStrictEqual({ kind: 'image', bytes: Uint8Array.of(1, 2, 3) });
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

test('it follows every page and keeps the supported Flash image models', async () => {
  const replies = [
    { models: [{ name: 'models/gemini-3.1-flash-image' }], nextPageToken: 'more' },
    { models: [{ name: 'models/gemini-3.1-flash-lite-image' }, { name: 'models/unrelated' }] },
  ];

  const api = startStandInAPI(() => Response.json(replies.shift()));

  const models = await createGeminiImages().listModels(api.context);

  expect(models).toStrictEqual([
    {
      model: 'gemini-3.1-flash-image',
      name: 'Nano Banana 2',
      description: 'Illustration and editing',
      generate: true,
      edit: true,
      maxReferences: 4,
      aspectRatios: ['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16'],
      resolutions: { '1K': 0.07, '2K': 0.11, '4K': 0.16 },
      dollars: { '1024x1024': 0.07, '1536x1024': 0.07, '1024x1536': 0.07 },
    },
    {
      model: 'gemini-3.1-flash-lite-image',
      name: 'Nano Banana 2 Lite',
      description: 'Simple illustrations',
      generate: true,
      edit: true,
      maxReferences: 4,
      aspectRatios: ['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16'],
      resolutions: { '1K': 0.04 },
      dollars: { '1024x1024': 0.04, '1536x1024': 0.04, '1024x1536': 0.04 },
    },
  ]);
});

test('it gives the status in place of the models when the list is refused', async () => {
  const api = startStandInAPI(() => Response.json({ error: 'no' }, { status: 403 }));

  const models = await createGeminiImages().listModels(api.context);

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

  const models = await createGeminiImages().listModels({ ...api.context, network });

  expect({ models, cancelled }).toStrictEqual({ models: { status: 403 }, cancelled: [true] });
});
