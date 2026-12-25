import { expect, test } from 'bun:test';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import { startImagesHost } from '../test-utils/start-images-host.ts';

function setupTest() {
  return startImagesHost();
}

test('it keeps no picture of a request that is forgotten while the draw is out, and settles the charge', async () => {
  const ctx = await setupTest();

  const reply = Promise.withResolvers<undefined>();
  const calls = { count: 0 };

  ctx.main.replyWith(async () => {
    calls.count += 1;

    await reply.promise;

    return { kind: 'image', bytes: await encodeTestPicture({ width: 60, height: 40 }, 'png') };
  });

  const drawing = ctx.assistant('images.draw', { prompt: 'a cove' });

  await waitFor(() => {
    expect(calls.count).toBe(1);
  });

  const started = await ctx.host.readOpenedLog();

  const action = started.findLast((event) => event.envelope.subject.type === 'kernel.action');

  await ctx.forget({ type: 'kernel.action', id: action?.envelope.subject.id ?? '' });

  reply.resolve(undefined);

  await drawing;
  await waitForQuiet();

  const listed = await ctx.assistant('images.list', {});

  expect(listed).toMatchObject({ kind: 'done', value: { images: [] } });
  expect(ctx.spending.listCharges()).toStrictEqual([0.04]);
});

test('it keeps an edit whose source is forgotten while the draw is out', async () => {
  const ctx = await setupTest();
  const first = await ctx.draw({ prompt: 'a cove' });

  const reply = Promise.withResolvers<undefined>();
  const calls = { count: 0 };

  ctx.main.replyWith(async () => {
    calls.count += 1;

    await reply.promise;

    return { kind: 'image', bytes: await encodeTestPicture({ width: 60, height: 40 }, 'png') };
  });

  const drawing = ctx.assistant('images.draw', { prompt: 'warmer', fromImageID: first.imageID });

  await waitFor(() => {
    expect(calls.count).toBe(1);
  });

  await ctx.you('images.forget', { imageID: first.imageID });

  reply.resolve(undefined);

  const drawn = await drawing;

  expect(drawn).toMatchObject({ kind: 'done', value: { fromImageID: first.imageID } });
});
