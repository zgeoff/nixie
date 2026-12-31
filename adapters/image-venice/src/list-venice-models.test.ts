import { expect, test } from 'bun:test';
import { listVeniceModels } from './list-venice-models.ts';
import { startStandInAPI } from './test-utils/start-stand-in-api.ts';

test('it discovers a new editor with a base image surcharge and per-tier prices for the connected account', async () => {
  const api = startStandInAPI(() =>
    Response.json({
      data: [
        {
          type: 'inpaint',
          id: 'ink-edit',
          model_spec: {
            constraints: {
              aspectRatios: ['auto', '19.5:9', '1:1'],
              resolutions: ['1K', '2K'],
              maxInputImages: 3,
            },
            pricing: {
              resolutions: { '1K': { usd: 0.04 }, '2K': { usd: 0.09 } },
              inputImages: { included: 0, additional: { usd: 0.01 } },
            },
          },
        },
      ],
    }),
  );

  const models = await listVeniceModels(api.context);

  expect(models).toStrictEqual([
    {
      model: 'ink-edit',
      name: 'ink-edit',
      description: '',
      generate: false,
      edit: true,
      maxReferences: 2,
      aspectRatios: ['19.5:9', '1:1'],
      canvas: false,
      resolutions: { '1K': 0.05, '2K': expect.closeTo(0.1) },
      dollars: { '1024x1024': 0.05, '1536x1024': 0.05, '1024x1536': 0.05 },
      extraReference: 0.01,
    },
  ]);

  expect(api.requests[0]?.headers.has('authorization')).toBe(true);
});

test('it keeps unpriced models and bundled rates and leaves out the background remover', async () => {
  const model_spec = { constraints: {} };

  const api = startStandInAPI(() =>
    Response.json({
      data: [
        { type: 'image', id: 'ink', model_spec },
        { type: 'image', id: 'z-image-turbo', model_spec },
        { type: 'image', id: 'bria-bg-remover', model_spec },
        {
          type: 'inpaint',
          id: 'ink-edit',
          model_spec: {
            constraints: {},
            pricing: {
              inpaint: { usd: 0.05 },
              inputImages: { included: 2, additional: { usd: 0.01 } },
            },
          },
        },
      ],
    }),
  );

  const models = await listVeniceModels(api.context);

  expect(models).toStrictEqual([
    {
      model: 'ink',
      name: 'ink',
      description: '',
      generate: true,
      edit: false,
      maxReferences: 0,
      aspectRatios: ['1:1', '3:2', '2:3', '16:9', '9:16', '4:3', '3:4'],
      canvas: true,
      resolutions: {},
      dollars: { '1024x1024': null, '1536x1024': null, '1024x1536': null },
    },
    {
      model: 'z-image-turbo',
      name: 'Z-Image Turbo',
      description: 'Fast photography and bilingual lettering',
      generate: true,
      edit: false,
      maxReferences: 0,
      aspectRatios: ['1:1', '3:2', '2:3', '16:9', '9:16', '4:3', '3:4'],
      canvas: true,
      resolutions: {},
      dollars: { '1024x1024': 0.01, '1536x1024': 0.01, '1024x1536': 0.01 },
    },
    {
      model: 'ink-edit',
      name: 'ink-edit',
      description: '',
      generate: false,
      edit: true,
      maxReferences: 2,
      aspectRatios: ['1:1', '3:2', '2:3', '16:9', '9:16', '4:3', '3:4'],
      canvas: true,
      resolutions: {},
      dollars: { '1024x1024': 0.05, '1536x1024': 0.05, '1024x1536': 0.05 },
      includedReferences: 1,
      extraReference: 0.01,
    },
  ]);
});

test('it gives the status in place of the models when the list is refused', async () => {
  const api = startStandInAPI(() => Response.json({ error: 'no' }, { status: 401 }));

  const models = await listVeniceModels(api.context);

  expect(models).toStrictEqual({ status: 401 });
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

  const models = await listVeniceModels({ ...api.context, network });

  expect({ models, cancelled }).toStrictEqual({ models: { status: 403 }, cancelled: [true] });
});
