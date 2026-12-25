import { expect, test } from 'bun:test';
import { makeHasPhoto } from './make-has-photo.ts';
import type { StagedImage, V1Image } from './types.ts';

function setupTest() {
  const images: V1Image[] = [];

  const staged = new Map<string, StagedImage>();

  return {
    images,
    staged,
    add: (imageID: string, image: Partial<V1Image>, references: readonly string[] | null = []) => {
      images.push({
        imageID,
        uuid: `uuid-${imageID}`,
        sequence: images.length + 1,
        position: 0,
        parentID: null,
        source: 'draw',
        sourceSequence: null,
        isPinned: false,
        profile: null,
        model: null,
        size: '8x8',
        createdAtMs: 0,
        ...image,
      });

      staged.set(imageID, {
        kind: 'present',
        content: new Uint8Array(),
        prompt: null,
        references,
        sourceFileID: null,
        isFromCodeAlone: imageID === 'chart',
      });
    },
  };
}

test('it follows a photo through each edit of it and each drawing that saw it', () => {
  const ctx = setupTest();

  ctx.add('fence', { source: 'photo' });
  ctx.add('chart', { source: 'file' });
  ctx.add('cropped', { source: 'file' });
  ctx.add('heron', {});
  ctx.add('fence-cartoon', { parentID: 'fence' });
  ctx.add('fence-night', { parentID: 'fence-cartoon' });
  ctx.add('heron-by-fence', { parentID: 'heron' }, ['chart', 'fence']);
  ctx.add('heron-chart', { parentID: 'heron' }, ['chart']);

  const hasPhoto = makeHasPhoto(ctx.images, ctx.staged);

  expect(
    ctx.images.filter((image) => hasPhoto(image.imageID)).map((image) => image.imageID),
  ).toStrictEqual(['fence', 'cropped', 'fence-cartoon', 'fence-night', 'heron-by-fence']);
});

test('it counts an image as a photo when nothing says what it was made from', () => {
  const ctx = setupTest();

  ctx.add('unsaid', {}, null);
  ctx.add('forgotten', {});
  ctx.add('edit-of-unknown', { parentID: 'never-kept' });
  ctx.staged.set('forgotten', { kind: 'gone', reason: 'forgotten' });

  const hasPhoto = makeHasPhoto(ctx.images, ctx.staged);

  expect(
    ['unsaid', 'forgotten', 'edit-of-unknown', 'no-row'].map((id) => hasPhoto(id)),
  ).toStrictEqual([true, true, true, true]);
});
