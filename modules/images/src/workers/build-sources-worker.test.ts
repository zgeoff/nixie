import { expect, test } from 'bun:test';
import { startImagesHost } from '../test-utils/start-images-host.ts';

function setupTest() {
  return startImagesHost();
}

test.each(['photo', 'code'] as const)(
  'it forgets an import once what brought its file is forgotten, from a %s, and keeps the edit',
  async (source) => {
    const ctx = await setupTest();
    const file = await ctx.writePicture(source);
    const imported = await ctx.import(file.fileID);
    const edit = await ctx.draw({ prompt: 'warmer', fromImageID: imported.imageID });

    await ctx.forget(file.parcel);
    await ctx.followSources();

    const listed = await ctx.assistant('images.list', {});

    expect(listed).toMatchObject({
      kind: 'done',
      value: {
        images: [
          { imageID: edit.imageID, isForgotten: false },
          { imageID: imported.imageID, isForgotten: true, fileID: null },
        ],
      },
    });
  },
);

test('it forgets every import down a line of them in one round, once what brought the first file is forgotten', async () => {
  const ctx = await setupTest();
  const photo = await ctx.writePicture('photo');
  const first = await ctx.import(photo.fileID);
  const second = await ctx.import(first.fileID);
  const third = await ctx.import(second.fileID);

  await ctx.forget(photo.parcel);
  await ctx.followSources();

  const listed = await ctx.assistant('images.list', {});

  expect(listed).toMatchObject({
    kind: 'done',
    value: {
      images: [
        { imageID: third.imageID, isForgotten: true, fileID: null },
        { imageID: second.imageID, isForgotten: true, fileID: null },
        { imageID: first.imageID, isForgotten: true, fileID: null },
      ],
    },
  });
});

test('it keeps an import of a drawing when the photo that the drawing started from is forgotten', async () => {
  const ctx = await setupTest();
  const photo = await ctx.writePicture('photo');
  const imported = await ctx.import(photo.fileID);
  const edit = await ctx.draw({ prompt: 'warmer', fromImageID: imported.imageID });
  const copy = await ctx.import(edit.fileID);

  await ctx.forget(photo.parcel);
  await ctx.followSources();

  const listed = await ctx.assistant('images.list', { isForgotten: false });

  expect(listed).toMatchObject({
    kind: 'done',
    value: { images: [{ imageID: copy.imageID }, { imageID: edit.imageID }] },
  });
});

test('it goes with the forgotten file itself at once, with its name', async () => {
  const ctx = await setupTest();
  const photo = await ctx.writePicture('photo');
  const imported = await ctx.import(photo.fileID);

  await ctx.assistant('images.name', { imageID: imported.imageID, name: 'the fence' });
  await ctx.forget({ type: 'files.file', id: photo.fileID });

  const listed = await ctx.assistant('images.list', {});

  expect(listed).toMatchObject({
    value: { images: [{ imageID: imported.imageID, isForgotten: true, name: null }] },
  });
});

test('it leaves an import alone while its file is there, and goes on after a restart', async () => {
  const ctx = await setupTest();
  const chart = await ctx.writePicture('code');
  const kept = await ctx.import(chart.fileID);
  const photo = await ctx.writePicture('photo');
  const gone = await ctx.import(photo.fileID);

  await ctx.forget(photo.parcel);
  await ctx.restart();
  await ctx.followSources();

  const listed = await ctx.assistant('images.list', { isForgotten: false });

  expect(listed).toMatchObject({ value: { images: [{ imageID: kept.imageID }] } });
  expect(JSON.stringify(listed)).not.toContain(gone.imageID);
});
