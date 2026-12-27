import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startImagesHost } from '../test-utils/start-images-host.ts';

function setupTest() {
  return startImagesHost();
}

test('it draws once nixie goes on, and tells the caller meanwhile that the draw waits', async () => {
  const ctx = await setupTest();

  await ctx.you('kernel.pause', {});

  const waits = await ctx.assistant('images.draw', { prompt: 'a cove' });

  const before = ctx.main.requests.length;

  await ctx.you('kernel.resume', {});

  await waitFor(async () => {
    const listed = await ctx.assistant('images.list', {});

    expect(listed).toMatchObject({ kind: 'done', value: { images: [{ prompt: 'a cove' }] } });
  });

  expect([waits.kind, before]).toStrictEqual(['sending', 0]);
});

test('it gives the money back when the picture to change is forgotten while the draw waits, and no request leaves', async () => {
  const ctx = await setupTest();
  const first = await ctx.draw({ prompt: 'a cove' });

  await ctx.you('kernel.pause', {});
  await ctx.assistant('images.draw', { prompt: 'warmer', fromImageID: first.imageID });
  await ctx.you('images.forget', { imageID: first.imageID });
  await ctx.you('kernel.resume', {});

  await waitFor(() => {
    expect(ctx.spending.listCharges()).toStrictEqual([0.04]);
  });

  expect(ctx.main.requests).toHaveLength(1);
});

test('it draws with the new key when the key is replaced while the draw waits', async () => {
  const ctx = await setupTest();

  await ctx.you('kernel.pause', {});
  await ctx.assistant('images.draw', { prompt: 'a cove' });
  await ctx.connect('main', 'another-key-5678');
  await ctx.you('kernel.resume', {});

  await waitFor(() => {
    expect(ctx.keysSent).toStrictEqual(['Bearer another-key-5678']);
  });
});

test('it fails with the money back when the provider is disconnected while the draw waits, though it was connected again', async () => {
  const ctx = await setupTest();

  await ctx.you('kernel.pause', {});
  await ctx.assistant('images.draw', { prompt: 'a cove' });
  await ctx.you('images.disconnect', { provider: 'main' });
  await ctx.connect('main', 'another-key-5678');
  await ctx.you('kernel.resume', {});

  await waitFor(() => {
    expect(ctx.spending.listCharges()).toStrictEqual([]);
  });

  expect(ctx.keysSent).toStrictEqual([]);
});

test('it keeps the model and the price it was asked with when the profile changes while the draw waits', async () => {
  const ctx = await setupTest();

  const dollars = { '1024x1024': 0.5, '1536x1024': 0.5, '1024x1536': 0.5 };

  await ctx.you('kernel.pause', {});
  await ctx.assistant('images.draw', { prompt: 'a cove' });

  await ctx.you('images.change-settings', {
    profiles: { main: { provider: 'main', model: 'model-z', dollars } },
  });

  await ctx.you('kernel.resume', {});

  await waitFor(() => {
    expect(ctx.main.requests.map((request) => request.model)).toStrictEqual(['model-a']);
  });

  expect(ctx.spending.listCharges()).toStrictEqual([0.04]);
});

test('it draws a card again when the profile changes while it waits, so no approval holds to an old price', async () => {
  const ctx = await startImagesHost({
    models: [
      {
        model: 'model-z',
        name: 'Ink',
        description: '',
        generate: true,
        edit: true,
        maxReferences: 4,
        dollars: { '1024x1024': 0.5, '1536x1024': 0.5, '1024x1536': 0.5 },
      },
    ],
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.operation === 'images.draw' ? 'ask' : 'allow',
        reason: { text: 'a draw asks', credits: [] },
      }),
  });

  const dollars = { '1024x1024': 0.5, '1536x1024': 0.5, '1024x1536': 0.5 };

  await ctx.assistant('images.draw', { prompt: 'a cove' });

  const [seen] = await ctx.readCards();

  await ctx.you('images.change-settings', {
    profiles: { main: { provider: 'main', model: 'model-z', dollars } },
  });

  invariant(seen !== undefined, 'the draw waits for an answer');

  await ctx.approve(seen);

  const before = ctx.main.requests.length;

  const [drawnAgain] = await ctx.readCards();

  invariant(drawnAgain !== undefined, 'the draw still waits');

  await ctx.approve(drawnAgain);

  await waitFor(() => {
    expect(ctx.main.requests.map((request) => request.model)).toStrictEqual(['model-z']);
  });

  expect([before, ctx.spending.listCharges()]).toStrictEqual([0, [0.5]]);
});
