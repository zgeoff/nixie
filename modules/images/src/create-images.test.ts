import { expect, test } from 'bun:test';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import invariant from 'tiny-invariant';
import { startImagesHost } from './test-utils/start-images-host.ts';

function setupTest() {
  return startImagesHost();
}

test('it keeps a picture of another feature, which can be named and drawn from like any other', async () => {
  const ctx = await setupTest();
  const source = await ctx.writePicture('code');

  const library = ctx.images.library;

  const bytes = await encodeTestPicture({ width: 80, height: 60 }, 'jpeg');
  const staged = await library.stage(bytes);

  invariant(staged.kind === 'staged', staged.kind);

  const kept = await ctx.host.host.writePorts((wired) =>
    library.save(wired, staged, {
      hasPhoto: false,
      copies: [{ type: 'files.file', id: source.fileID }],
    }),
  );

  await ctx.assistant('images.name', { imageID: kept.imageID, name: 'the wall' });

  const read = await ctx.assistant('images.read', { imageID: kept.imageID });

  await ctx.forget(source.parcel);
  await ctx.followSources();

  const after = await ctx.assistant('images.read', { imageID: kept.imageID });

  expect([read, after]).toMatchObject([
    { kind: 'done', value: { name: 'the wall', origin: 'file', size: '80x60' } },
    { kind: 'refused', refusal: { kind: 'forgotten' } },
  ]);
});

test('it takes the name with a picture whose source is no file, once you forget the source', async () => {
  const ctx = await setupTest();
  const source = await ctx.writePicture('photo');

  const library = ctx.images.library;

  const bytes = await encodeTestPicture({ width: 80, height: 60 }, 'jpeg');
  const staged = await library.stage(bytes);

  invariant(staged.kind === 'staged', staged.kind);

  const kept = await ctx.host.host.writePorts((wired) =>
    library.save(wired, staged, { hasPhoto: true, copies: [source.parcel] }),
  );

  await ctx.assistant('images.name', { imageID: kept.imageID, name: 'the wall' });
  await ctx.forget(source.parcel);

  const listed = await ctx.assistant('images.list', {});

  expect(listed).toMatchObject({
    kind: 'done',
    value: { images: [{ imageID: kept.imageID, isForgotten: true, name: null }] },
  });
});

test('it stages no bytes that are no picture', async () => {
  const ctx = await setupTest();
  const staged = await ctx.images.library.stage(new Uint8Array([1, 2, 3]));

  expect(staged.kind).toBe('unreadable');
});
