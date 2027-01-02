import { expect, test } from 'bun:test';
import { startImagesHost } from '../test-utils/start-images-host.ts';

function setupTest() {
  return startImagesHost();
}

test('it keeps a picture of a code run at its own size, and shows it', async () => {
  const ctx = await setupTest();
  const chart = await ctx.writePicture('code', 1920, 480);
  const imported = await ctx.assistant('images.import', { fileID: chart.fileID });

  expect(imported).toMatchObject({
    kind: 'done',
    value: { imageID: expect.any(String), size: '1920x480', fileID: expect.any(String) },
  });
});

test('it shrinks a picture until its long side is 2048 pixels', async () => {
  const ctx = await setupTest();
  const photo = await ctx.writePicture('photo', 4000, 1000);
  const imported = await ctx.assistant('images.import', { fileID: photo.fileID });

  expect(imported).toMatchObject({ kind: 'done', value: { size: '2048x512' } });
});

test('it refuses a file that does not decode as a picture', async () => {
  const ctx = await setupTest();
  const note = await ctx.writeFile('code', new TextEncoder().encode('not a picture'));
  const refused = await ctx.assistant('images.import', { fileID: note.fileID });

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'not-a-picture' } });
});

test('it imports a saved picture from a different thread', async () => {
  const ctx = await setupTest();
  const photo = await ctx.writePicture('photo');
  const imported = await ctx.inOtherThread('images.import', { fileID: photo.fileID });

  expect(imported).toMatchObject({ kind: 'done', value: { size: '64x48' } });
});

test('it rejects an unknown file ID', async () => {
  const ctx = await setupTest();
  const unknown = await ctx.assistant('images.import', { fileID: 'fle_none' });

  expect(unknown).toMatchObject({ kind: 'invalid', issues: [{ path: ['fileID'] }] });
});

test('it lets every thread use an imported picture', async () => {
  const ctx = await setupTest();
  const photo = await ctx.writePicture('photo');
  const imported = await ctx.import(photo.fileID);
  const read = await ctx.inOtherThread('images.read', { imageID: imported.imageID });

  expect(read).toMatchObject({ kind: 'done', value: { origin: 'photo', size: '64x48' } });
});

test.each([
  { source: 'photo', isPhoto: true },
  { source: 'code', isPhoto: false },
] as const)('it marks a picture from $source, and a copy of it, alike', async (row) => {
  const ctx = await setupTest();
  const file = await ctx.writePicture(row.source);
  const imported = await ctx.import(file.fileID);
  const copy = await ctx.import(imported.fileID);
  const read = await ctx.assistant('images.read', { imageID: copy.imageID });

  expect(read).toMatchObject({
    kind: 'done',
    value: { origin: row.isPhoto ? 'photo' : 'file' },
  });
});
