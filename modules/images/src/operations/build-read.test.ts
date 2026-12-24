import { expect, test } from 'bun:test';
import { startImagesHost } from '../test-utils/start-images-host.ts';

function setupTest() {
  return startImagesHost();
}

test('it shows a picture again with the prompt it was drawn from, whole or one part of it', async () => {
  const ctx = await setupTest();
  const drawn = await ctx.draw({ prompt: 'a small cove' });

  const region = { left: 0.5, top: 0, width: 0.25, height: 1 };

  const whole = await ctx.assistant('images.read', { imageID: drawn.imageID });
  const part = await ctx.assistant('images.read', { imageID: drawn.imageID, region });

  expect([whole, part]).toMatchObject([
    {
      kind: 'done',
      value: {
        isForgotten: false,
        imageID: drawn.imageID,
        prompt: 'a small cove',
        size: '100x50',
        picture: { fileID: drawn.fileID },
      },
    },
    { kind: 'done', value: { picture: { fileID: drawn.fileID, region } } },
  ]);
});

test('it shows the source of a forgotten picture and nothing else, so the chain goes on', async () => {
  const ctx = await setupTest();
  const first = await ctx.draw({ prompt: 'a cove' });
  const second = await ctx.draw({ prompt: 'warmer', fromImageID: first.imageID });

  await ctx.assistant('images.forget', { imageID: second.imageID });

  const read = await ctx.assistant('images.read', { imageID: second.imageID });

  expect(ctx.readValue(read)).toStrictEqual({
    isForgotten: true,
    imageID: second.imageID,
    fromImageID: first.imageID,
  });
});

test('it refuses a picture that is not in the library', async () => {
  const ctx = await setupTest();
  const refused = await ctx.assistant('images.read', { imageID: 'img_none' });

  expect(refused).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'no-image' },
    sentence: 'No picture in the library has that ID.',
  });
});
