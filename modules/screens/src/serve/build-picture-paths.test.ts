import { expect, test } from 'bun:test';
import { buildPicturePaths } from './build-picture-paths.ts';

test('#buildPicturePaths gives a picture under its own ID, and under the one that an earlier system gave it', () => {
  const paths = buildPicturePaths(
    [
      { originalID: 'file-1', fileID: 'copy-1', bytes: 1 },
      { originalID: 'file-2', fileID: 'copy-2', bytes: 1, earlierID: 'img_heron1' },
    ],
    'pages/index.html',
  );

  expect(paths).toStrictEqual({
    'file-1': '../pictures/file-1',
    'file-2': '../pictures/file-2',
    img_heron1: '../pictures/file-2',
  });
});
