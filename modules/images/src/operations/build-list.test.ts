import { expect, test } from 'bun:test';
import { startImagesHost } from '../test-utils/start-images-host.ts';

function setupTest() {
  return startImagesHost();
}

test('it lists the pictures newest first, each with its facts', async () => {
  const ctx = await setupTest();
  const first = await ctx.draw({ prompt: 'first cove' });
  const second = await ctx.draw({ prompt: 'warmer light', fromImageID: first.imageID });

  await ctx.assistant('images.name', { imageID: first.imageID, name: 'cove, draft' });
  await ctx.assistant('images.name', { imageID: first.imageID, name: 'cove, final' });
  await ctx.assistant('images.pin', { imageID: first.imageID });

  const listed = await ctx.assistant('images.list', {});

  expect(listed).toMatchObject({
    kind: 'done',
    value: {
      images: [
        {
          imageID: second.imageID,
          fromImageID: first.imageID,
          fileID: second.fileID,
          origin: 'drawn',
          size: '100x50',
          name: null,
          prompt: 'warmer light',
          isPinned: false,
          isForgotten: false,
          madeAtMs: 0,
        },
        {
          imageID: first.imageID,
          fromImageID: null,
          fileID: first.fileID,
          origin: 'drawn',
          size: '100x50',
          name: 'cove, final',
          prompt: 'first cove',
          isPinned: true,
          isForgotten: false,
          madeAtMs: 0,
        },
      ],
      next: null,
    },
  });
});

test('it gives each picture the ID that the assistant reads for it', async () => {
  const ctx = await setupTest();
  const first = await ctx.draw({ prompt: 'first cove' });
  const second = await ctx.draw({ prompt: 'second cove' });

  const shortIDs = [await ctx.readShortID(second.imageID), await ctx.readShortID(first.imageID)];

  const listed = await ctx.you('images.list', {});

  expect(listed).toMatchObject({
    kind: 'done',
    value: { images: shortIDs.map((shortID) => ({ shortID })) },
  });
});

test('it pages the list, and hands back where the next page starts', async () => {
  const ctx = await setupTest();

  await ctx.draw({ prompt: 'first cove' });

  const second = await ctx.draw({ prompt: 'second cove' });

  await ctx.draw({ prompt: 'third cove' });

  const page = await ctx.assistant('images.list', { limit: 2 });
  const rest = await ctx.assistant('images.list', { limit: 2, after: second.imageID });

  expect([page, rest]).toMatchObject([
    {
      value: {
        images: [{ prompt: 'third cove' }, { prompt: 'second cove' }],
        next: second.imageID,
      },
    },
    { value: { images: [{ prompt: 'first cove' }], next: null } },
  ]);
});

test('it lists only the pinned pictures, or only the edits of one, when asked', async () => {
  const ctx = await setupTest();
  const first = await ctx.draw({ prompt: 'first cove' });

  await ctx.draw({ prompt: 'warmer light', fromImageID: first.imageID });
  await ctx.draw({ prompt: 'a lighthouse' });
  await ctx.assistant('images.pin', { imageID: first.imageID });

  const pinned = await ctx.assistant('images.list', { isPinned: true });
  const edits = await ctx.assistant('images.list', { fromImageID: first.imageID });

  expect([pinned, edits]).toMatchObject([
    { value: { images: [{ prompt: 'first cove' }] } },
    { value: { images: [{ prompt: 'warmer light' }] } },
  ]);
});

test('it lists a forgotten picture with no words and no file, unless the caller leaves it out', async () => {
  const ctx = await setupTest();
  const first = await ctx.draw({ prompt: 'first cove' });

  await ctx.assistant('images.name', { imageID: first.imageID, name: 'cove, final' });
  await ctx.assistant('images.forget', { imageID: first.imageID });

  const all = await ctx.assistant('images.list', {});
  const kept = await ctx.assistant('images.list', { isForgotten: false });

  expect([all, kept]).toMatchObject([
    {
      value: {
        images: [
          { imageID: first.imageID, fileID: null, prompt: null, name: null, isForgotten: true },
        ],
      },
    },
    { value: { images: [] } },
  ]);
});

test('it refuses to go on after a picture that is not in the library', async () => {
  const ctx = await setupTest();
  const refused = await ctx.assistant('images.list', { after: 'img_none' });

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'no-image' } });
});
