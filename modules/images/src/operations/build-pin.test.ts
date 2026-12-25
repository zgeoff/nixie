import { expect, test } from 'bun:test';
import { startImagesHost } from '../test-utils/start-images-host.ts';

function setupTest() {
  return startImagesHost();
}

test('it pins a picture, and unpins it again', async () => {
  const ctx = await setupTest();
  const drawn = await ctx.draw({ prompt: 'a cove' });

  await ctx.assistant('images.pin', { imageID: drawn.imageID });

  const pinned = await ctx.assistant('images.list', { isPinned: true });

  await ctx.assistant('images.unpin', { imageID: drawn.imageID });

  const left = await ctx.assistant('images.list', { isPinned: true });

  expect([pinned, left]).toMatchObject([
    { value: { images: [{ imageID: drawn.imageID }] } },
    { value: { images: [] } },
  ]);
});
