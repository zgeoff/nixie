import { expect, test } from 'bun:test';
import { buildEmptyFiles } from './build-empty-files.ts';

test('it takes no upload and finds no file', async () => {
  const files = buildEmptyFiles();

  const answers = await Promise.all([
    files.writeUpload('file-1', { name: 'bean.png', bytes: new Uint8Array([1]) }),
    files.readOpened('file-1'),
    files.readThumbnail('file-1'),
  ]);

  expect(answers).toStrictEqual([{ kind: 'no-upload' }, { kind: 'missing' }, { kind: 'missing' }]);
});
