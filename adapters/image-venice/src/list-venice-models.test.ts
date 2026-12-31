import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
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

  invariant(Array.isArray(models), 'the provider listed its models');

  expect(models[0]).toMatchObject({
    model: 'ink-edit',
    aspectRatios: ['19.5:9', '1:1'],
    edit: true,
    generate: false,
    maxReferences: 2,
    extraReference: 0.01,
  });

  expect(models[0]?.resolutions['2K']).toBeCloseTo(0.1);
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

  invariant(Array.isArray(models), 'the provider listed its models');

  expect(models.map((item) => [item.model, item.dollars['1024x1024']])).toStrictEqual([
    ['ink', null],
    ['z-image-turbo', 0.01],
    ['ink-edit', 0.05],
  ]);

  expect(models[2]?.includedReferences).toBe(1);
});

test('it gives the status in place of the models when the list is refused', async () => {
  const api = startStandInAPI(() => Response.json({ error: 'no' }, { status: 401 }));

  const models = await listVeniceModels(api.context);

  expect(models).toStrictEqual({ status: 401 });
});
