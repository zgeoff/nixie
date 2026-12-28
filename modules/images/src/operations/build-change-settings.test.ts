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

test('it replaces every profile without taking a new price from an older client', async () => {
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
      },
    },
    providers: [
      { id: 'main', name: 'Main Pictures', isConnected: true },
      { id: 'second', name: 'Second Pictures', isConnected: true },
    ],
  });
});

test.each([
  { sent: 'no price', price: {} },
  {
    sent: 'another price',
    price: { dollars: { '1024x1024': 0.01, '1536x1024': 0.01, '1024x1536': 0.01 } },
  },
])('it keeps each saved price when an edit of the same model sends $sent', async (row) => {
  const ctx = await setupTest();

  await ctx.seedProfiles({
    main: {
      provider: 'main',
      model: 'model-k',
      dollars: { '1024x1024': 0.11, '1536x1024': 0.13, '1024x1536': null },
    },
    poster: {
      provider: 'second',
      model: 'model-p',
      dollars: { '1024x1024': 0.17, '1536x1024': 0.19, '1024x1536': 0.19 },
    },
  });

  await ctx.you('images.change-settings', {
    profiles: {
      main: { provider: 'main', model: 'model-k', editReferences: 2, ...row.price },
      poster: { provider: 'second', model: 'model-p', ...row.price },
    },
  });

  const read = await ctx.you('images.read-settings', {});

  expect(ctx.readValue(read)).toStrictEqual({
    defaultProfile: 'main',
    profiles: {
      main: {
        provider: 'main',
        model: 'model-k',
        editReferences: 2,
        dollars: { '1024x1024': 0.11, '1536x1024': 0.13, '1024x1536': null },
      },
      poster: {
        provider: 'second',
        model: 'model-p',
        dollars: { '1024x1024': 0.17, '1536x1024': 0.19, '1024x1536': 0.19 },
      },
    },
    providers: [
      { id: 'main', name: 'Main Pictures', isConnected: true },
      { id: 'second', name: 'Second Pictures', isConnected: true },
    ],
  });
});

test('it charges the saved price for a draw after an edit that sends none', async () => {
  const ctx = await setupTest();

  await ctx.seedProfiles({
    main: {
      provider: 'main',
      model: 'model-k',
      dollars: { '1024x1024': 0.11, '1536x1024': 0.13, '1024x1536': 0.13 },
    },
  });

  await ctx.you('images.change-settings', {
    profiles: {
      main: { provider: 'main', model: 'model-k' },
      poster: { provider: 'second', model: 'model-p' },
    },
  });

  await ctx.draw({ prompt: 'a cove' });

  expect(ctx.spending.listCharges()).toStrictEqual([0.11]);
});

test.each([
  { change: 'model', name: 'main', provider: 'main', model: 'model-z' },
  { change: 'provider', name: 'main', provider: 'second', model: 'model-k' },
  { change: 'name', name: 'poster', provider: 'main', model: 'model-k' },
])(
  'it drops the saved price when the $change changes, even when the edit sends it',
  async (row) => {
    const ctx = await setupTest();

    const dollars = { '1024x1024': 0.11, '1536x1024': 0.13, '1024x1536': 0.13 };

    await ctx.seedProfiles({ main: { provider: 'main', model: 'model-k', dollars } });

    await ctx.you('images.change-settings', {
      defaultProfile: row.name,
      profiles: { [row.name]: { provider: row.provider, model: row.model, dollars } },
    });

    const read = await ctx.you('images.read-settings', {});

    expect(ctx.readValue(read)).toStrictEqual({
      defaultProfile: row.name,
      profiles: { [row.name]: { provider: row.provider, model: row.model } },
      providers: [
        { id: 'main', name: 'Main Pictures', isConnected: true },
        { id: 'second', name: 'Second Pictures', isConnected: true },
      ],
    });
  },
);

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
