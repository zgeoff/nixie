import { expect, test } from 'bun:test';
import { startImagesHost } from '../test-utils/start-images-host.ts';

test('it uses the last list of a permitted account for format and pricing', async () => {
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

  const ctx = await startImagesHost({ discovered: [entry] });

  await ctx.draw({ prompt: 'river', aspectRatio: '16:9', resolution: '2K' });

  expect(ctx.main.requests[0]?.format).toStrictEqual({
    aspectRatio: '16:9',
    resolution: '2K',
    canvas: false,
  });

  expect(ctx.spending.listCharges()).toStrictEqual([0.13]);

  await ctx.disconnect('main');

  const saved = await ctx.you('images.read-settings', {});

  expect(JSON.stringify(ctx.readValue(saved))).not.toContain('Ink');
});

test('it honours separate size prices on two profiles for the same account and discovered model', async () => {
  const entry = {
    model: 'model-a',
    name: 'Ink',
    description: 'Ink',
    edit: false,
    generate: true,
    maxReferences: 0,
    resolutions: { '2K': 0.14 },
    dollars: { '1024x1024': 0.1, '1536x1024': 0.1, '1024x1536': 0.1 },
  };

  const ctx = await startImagesHost({ discovered: [entry] });

  const profile = { connectionID: 'main', provider: 'main', model: entry.model };

  await ctx.seedProfiles({
    main: { ...profile, dollars: { ...entry.dollars, '1024x1024': 0 } },
    poster: { ...profile, dollars: { ...entry.dollars, '1024x1024': 0.08 } },
    standard: profile,
  });

  await ctx.draw({ prompt: 'rain', profile: 'main' });
  await ctx.draw({ prompt: 'clouds', profile: 'poster' });
  await ctx.draw({ prompt: 'mist', profile: 'standard' });
  await ctx.draw({ prompt: 'hail', profile: 'poster', resolution: '2K' });

  expect(ctx.spending.listCharges()).toStrictEqual([0, 0.08, 0.1, 0.14]);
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
    discovered: [{ ...entry, model: 'other' }],
  });

  await ctx.draw({ prompt: 'A footbridge', aspectRatio: '16:9', resolution: '2K' });

  expect(ctx.main.requests[0]?.format?.aspectRatio).toBe('16:9');
});
