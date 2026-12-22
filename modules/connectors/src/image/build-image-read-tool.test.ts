import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildStubImageProvider } from '../test-utils/build-stub-image-provider';
import { readImageID, readToolResult } from '../test-utils/read-tool-result';
import { startTestImages } from '../test-utils/start-test-images';

test('it shows a stored image again with the prompt it was drawn from', async () => {
  const ctx = await startTestImages({
    providers: { main: buildStubImageProvider(), second: buildStubImageProvider() },
  });

  const drawn = await ctx.read('image.draw', { prompt: 'a small cove' });
  const reply = await ctx.call('image.read', { image: readImageID(drawn) });

  expect(readToolResult(reply)).toStrictEqual({
    image: readImageID(drawn),
    from: null,
    prompt: 'a small cove',
    size: '100x50',
  });

  expect(reply.content.map((block) => block.type)).toStrictEqual(['text', 'image']);
});

test('it shows only the region of a stored image, enlarged', async () => {
  const ctx = await startTestImages({
    providers: { main: buildStubImageProvider(), second: buildStubImageProvider() },
  });

  const drawn = await ctx.read('image.draw', { prompt: 'a small cove' });

  const reply = await ctx.call('image.read', {
    image: readImageID(drawn),
    region: { left: 0.5, top: 0, width: 0.25, height: 1 },
  });

  const shown = reply.content.find((block) => block.type === 'image');

  invariant(shown?.type === 'image');

  // the drawing is 100 by 50 pixels, so the region is 25 by 50
  expect(new Bun.Image(Buffer.from(shown.data, 'base64')).metadata()).resolves.toMatchObject({
    width: 784,
    height: 1568,
  });
});

test('it refuses an image that does not exist', async () => {
  const ctx = await startTestImages({
    providers: { main: buildStubImageProvider(), second: buildStubImageProvider() },
  });

  const reply = await ctx.call('image.read', { image: 'nosuchimage' });

  expect(readToolResult(reply)).toMatchObject({ refused: { code: 'UNKNOWN_IMAGE' } });
});
