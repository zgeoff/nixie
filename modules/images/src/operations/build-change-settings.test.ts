import { expect, test } from 'bun:test';
import { startImagesHost } from '../test-utils/start-images-host.ts';

function setupTest() {
  return startImagesHost();
}

test('it draws with a changed default at once', async () => {
  const ctx = await setupTest();

  await ctx.you('images.change-settings', { defaultProfile: 'second' });
  await ctx.draw({ prompt: 'a cove' });

  expect([ctx.main.requests.length, ctx.second.requests.length]).toStrictEqual([0, 1]);
});

test('it replaces every profile, and shows the prices to you', async () => {
  const ctx = await setupTest();

  await ctx.you('images.change-settings', {
    defaultProfile: 'sketch',
    profiles: {
      sketch: {
        provider: 'second',
        model: 'model-s',
        dollars: { '1024x1024': 0.1, '1536x1024': 0.2, '1024x1536': 0.2 },
      },
    },
  });

  const read = await ctx.you('images.read-settings', {});

  expect(ctx.readValue(read)).toStrictEqual({
    defaultProfile: 'sketch',
    profiles: {
      sketch: {
        provider: 'second',
        model: 'model-s',
        dollars: { '1024x1024': 0.1, '1536x1024': 0.2, '1024x1536': 0.2 },
      },
    },
    providers: [
      { id: 'main', name: 'Main Pictures', isConnected: true },
      { id: 'second', name: 'Second Pictures', isConnected: true },
    ],
  });
});

test.each([
  {
    problem: 'a provider that this nixie lacks',
    input: {
      profiles: {
        main: {
          provider: 'easel',
          model: 'm',
          dollars: { '1024x1024': 0.1, '1536x1024': 0.2, '1024x1536': 0.2 },
        },
      },
    },
    kind: 'refused',
  },
  {
    problem: 'a default that names no profile',
    input: { defaultProfile: 'easel' },
    kind: 'refused',
  },
  {
    problem: 'a default that names what every object has',
    input: { defaultProfile: 'constructor' },
    kind: 'refused',
  },
  {
    problem: 'a price of 0',
    input: {
      profiles: {
        main: {
          provider: 'main',
          model: 'm',
          dollars: { '1024x1024': 0, '1536x1024': 0.2, '1024x1536': 0.2 },
        },
      },
    },
    kind: 'invalid',
  },
])('it refuses $problem, and changes nothing', async (row) => {
  const ctx = await setupTest();
  const before = await ctx.you('images.read-settings', {});
  const refused = await ctx.you('images.change-settings', row.input);
  const after = await ctx.you('images.read-settings', {});

  expect(refused.kind).toBe(row.kind);
  expect(ctx.readValue(after)).toStrictEqual(ctx.readValue(before));
});

test('it keeps the other models available when a provider lists an invalid price', async () => {
  const entry = {
    model: 'sketch',
    name: 'Sketch',
    description: 'Fine lines',
    generate: true,
    edit: false,
    maxReferences: 0,
    dollars: { '1024x1024': 0.05, '1536x1024': 0.05, '1024x1536': 0.05 },
  };

  const ctx = await startImagesHost({
    models: [{ ...entry, model: 'bad', dollars: { ...entry.dollars, '1024x1024': -1 } }, entry],
  });

  const result = await ctx.you('images.read-settings', {});

  expect(ctx.readValue(result)).toMatchObject({
    providers: [{ id: 'main', models: [entry] }, { id: 'second' }],
  });
});
