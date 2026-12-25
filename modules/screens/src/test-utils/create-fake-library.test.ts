import { expect, test } from 'bun:test';
import { createFakeLibrary } from './create-fake-library.ts';

test('#createFakeLibrary stages a picture by its size, and calls each file a photo until a test says otherwise', async () => {
  const library = createFakeLibrary();

  const staged = await library.stage(new Uint8Array([1, 2, 3]));

  expect({ staged, saved: library.saved, areAllPhotos: library.areAllPhotos }).toStrictEqual({
    staged: { kind: 'staged', staged: 'staged-3', size: { width: 1, height: 1 } },
    saved: [],
    areAllPhotos: true,
  });
});
