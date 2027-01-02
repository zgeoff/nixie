import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { IMAGES_MIGRATIONS } from '../schema/images-migrations.ts';
import type { ImagesTables } from '../types.ts';
import { IMAGES_PROJECTION } from './images-projection.ts';

function setupTest() {
  return createProjectionStore({
    owner: buildOwner<ImagesTables>('images', IMAGES_MIGRATIONS),
    projection: IMAGES_PROJECTION,
    readRows: (db) => db.selectFrom('images_images').selectAll().orderBy('seq').execute(),
  });
}

test('it keeps a forgotten picture in its place with no words, the same live and rebuilt', async () => {
  const ctx = await setupTest();

  const image = { type: 'images.image', id: 'image-1' };

  await ctx.append(
    {
      kind: 'images.imported',
      subject: image,
      clear: {
        file: 'file-1',
        sources: [{ type: 'files.file', id: 'photo-1' }],
        size: '64x48',
        hasPhoto: true,
      },
    },
    1000,
  );

  await ctx.append({ kind: 'images.named', subject: image, payload: { name: 'the fence' } }, 2000);
  await ctx.append({ kind: 'images.pinned', subject: image }, 3000);
  await ctx.erase({ subject: image });

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows.live).toMatchObject([
    { image_id: 'image-1', is_forgotten: 1, name_event_id: null, has_photo: 1 },
  ]);

  expect(rows.rebuilt).toStrictEqual(rows.live);
});
