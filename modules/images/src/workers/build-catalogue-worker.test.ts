import { expect, test } from 'bun:test';
import { startImagesHost } from '../test-utils/start-images-host.ts';

test('it keeps the last catalogue after a restart and a failed refresh, then clears it on disconnect', async () => {
  const entry = {
    model: 'model-a',
    name: 'Ink',
    description: 'Ink',
    edit: false,
    generate: true,
    maxReferences: 0,
    aspectRatios: ['1:1', '16:9'],
    resolutions: { '2K': 0.13 },
    dollars: { '1024x1024': 0.1, '1536x1024': 0.1, '1024x1536': 0.1 },
  };

  const catalogue: { rows: unknown[] } = { rows: [entry] };

  const ctx = await startImagesHost({ listModels: () => Promise.resolve(catalogue.rows) });

  await ctx.refreshModels();

  catalogue.rows = [];

  await ctx.restart();
  await ctx.refreshModels();

  const saved = await ctx.you('images.read-settings', {});

  expect(ctx.readValue(saved)).toMatchObject({
    providers: [{ models: [entry] }, { id: 'second' }],
  });

  await ctx.draw({ prompt: 'river', aspectRatio: '16:9', resolution: '2K' });

  expect(ctx.main.requests[0]?.format).toStrictEqual({
    aspectRatio: '16:9',
    resolution: '2K',
    canvas: false,
  });

  expect(ctx.spending.listCharges()).toStrictEqual([0.13]);

  await ctx.you('images.disconnect', { provider: 'main' });

  const disconnected = await ctx.you('images.read-settings', {});

  expect(ctx.readValue(disconnected)).toMatchObject({
    providers: [{ id: 'main', isConnected: false }, { id: 'second' }],
  });

  expect(JSON.stringify(ctx.readValue(disconnected))).not.toContain('Ink');
});

test('it refuses an unsupported aspect ratio before charging or submitting a drawing', async () => {
  const ctx = await startImagesHost();
  const result = await ctx.assistant('images.draw', { prompt: 'river', aspectRatio: '16:9' });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'unsupported-input' } });
  expect(ctx.spending.listCharges()).toStrictEqual([]);
  expect(ctx.main.requests).toStrictEqual([]);
});

test('it preserves an enabled model’s bundled formats when the account list omits it', async () => {
  const entry = {
    model: 'model-a',
    name: 'Ink',
    description: 'Ink',
    edit: false,
    generate: true,
    maxReferences: 0,
    aspectRatios: ['16:9'],
    resolutions: { '2K': 0.13 },
    dollars: { '1024x1024': 0.1, '1536x1024': 0.1, '1024x1536': 0.1 },
  };

  const ctx = await startImagesHost({
    models: [entry],
    listModels: () => Promise.resolve([{ ...entry, model: 'other' }]),
  });

  await ctx.refreshModels();
  await ctx.draw({ prompt: 'A footbridge', aspectRatio: '16:9', resolution: '2K' });

  expect(ctx.main.requests[0]?.format?.aspectRatio).toBe('16:9');
});

test('it ignores an old catalogue response when the key changed during the request', async () => {
  const entered = Promise.withResolvers<void>();
  const response = Promise.withResolvers<unknown[]>();

  const ctx = await startImagesHost({
    listModels: () => {
      entered.resolve();

      return response.promise;
    },
  });

  const refresh = ctx.refreshModels();

  await entered.promise;

  await ctx.connect('main', 'another-picture-key');

  response.resolve([
    {
      model: 'old',
      name: 'Before',
      description: '',
      generate: true,
      edit: false,
      maxReferences: 0,
      dollars: { '1024x1024': 0.01, '1536x1024': 0.01, '1024x1536': 0.01 },
    },
  ]);

  await refresh;

  const settings = await ctx.you('images.read-settings', {});

  expect(JSON.stringify(ctx.readValue(settings))).not.toContain('Before');
});

test('it saves the models of a key that was connected before the release named their path', async () => {
  const entry = {
    model: 'model-a',
    name: 'Ink',
    description: 'Ink',
    edit: false,
    generate: true,
    maxReferences: 0,
    dollars: { '1024x1024': 0.1, '1536x1024': 0.1, '1024x1536': 0.1 },
  };

  const ctx = await startImagesHost({
    keySites: {
      origins: ['https://main.example'],
      paths: ['/draw'],
      methods: ['POST'],
      placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
    },
    listModels: async (context) => {
      const response = await context.network.fetch('https://main.example/models', {
        secret: context.secret,
        signal: context.signal,
      });

      return response.ok ? [entry] : { status: response.status };
    },
  });

  await ctx.restart({
    keySites: {
      origins: ['https://main.example'],
      paths: ['/draw', '/models'],
      methods: ['POST', 'GET'],
      placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
    },
  });

  await ctx.refreshModels();

  const saved = await ctx.you('images.read-settings', {});

  expect(ctx.readValue(saved)).toStrictEqual({
    defaultProfile: 'main',
    profiles: {
      main: {
        provider: 'main',
        model: 'model-a',
        dollars: { '1024x1024': 0.04, '1536x1024': 0.06, '1024x1536': 0.06 },
      },
      second: {
        provider: 'second',
        model: 'model-b',
        dollars: { '1024x1024': 0.04, '1536x1024': 0.06, '1024x1536': 0.06 },
      },
    },
    providers: [
      { id: 'main', name: 'Main Pictures', isConnected: true, models: [entry] },
      { id: 'second', name: 'Second Pictures', isConnected: true },
    ],
  });
});

test('it logs that a model list was refused for where the key may go', async () => {
  const ctx = await startImagesHost({
    listModels: async (context) => {
      await context.network.fetch('https://main.example/models', {
        secret: context.secret,
        signal: context.signal,
      });

      return [];
    },
  });

  await ctx.refreshModels();

  expect(ctx.logged).toContainEqual([
    'images.catalogue_failed',
    {
      feature: 'images',
      provider: 'main',
      error: 'SecretRefusedError',
      code: 'OUTSIDE_SITES',
      hint: 'connect the key again',
    },
    'warn',
  ]);
});

test('it logs the status of a model list that the provider refused', async () => {
  const ctx = await startImagesHost({ listModels: () => Promise.resolve({ status: 403 }) });

  await ctx.refreshModels();

  expect(ctx.logged).toContainEqual([
    'images.catalogue_failed',
    { feature: 'images', provider: 'main', status: 403 },
    'warn',
  ]);
});
