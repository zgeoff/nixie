import { expect, test } from 'bun:test';
import { buildPicturePaths } from './build-picture-paths.ts';

test('#buildPicturePaths gives a picture under its own ID, the one that the assistant reads, and the one that an earlier system gave it', () => {
  const paths = buildPicturePaths(
    [
      { originalID: 'file-1', shortID: null },
      { originalID: 'file-2', shortID: 'fle_3k9a', earlierID: 'img_heron1' },
    ],
    'pages/index.html',
  );

  expect(paths).toStrictEqual({
    'file-1': '../pictures/file-1',
    'file-2': '../pictures/file-2',
    fle_3k9a: '../pictures/file-2',
    img_heron1: '../pictures/file-2',
  });
});
