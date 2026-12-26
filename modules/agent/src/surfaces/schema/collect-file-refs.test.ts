import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { collectFileRefs } from './collect-file-refs.ts';

function setupTest() {
  const region = z.object({
    left: z.number(),
    top: z.number(),
    width: z.number(),
    height: z.number(),
  });

  const picture = z.object({ file: field.file({ isShown: true }), region: region.optional() });
  const value = z.object({ fileIDs: z.array(field.file()), picture: picture.optional() });

  return { schema: z.toJSONSchema(value) };
}

test('it tells the pictures that a value shows from the files that it only names', () => {
  const ctx = setupTest();
  const region = { left: 0.5, top: 0, width: 0.5, height: 1 };

  const refs = collectFileRefs(ctx.schema, {
    fileIDs: ['file-1', 'file-2'],
    picture: { file: 'file-3', region },
  });

  expect(refs).toStrictEqual({
    files: [{ fileID: 'file-1' }, { fileID: 'file-2' }],
    pictures: [{ fileID: 'file-3', region }],
  });
});

test('it shows the whole picture when no region stands beside it', () => {
  const ctx = setupTest();

  expect(collectFileRefs(ctx.schema, { fileIDs: [], picture: { file: 'file-3' } })).toStrictEqual({
    files: [],
    pictures: [{ fileID: 'file-3' }],
  });
});

test('it finds a file that names a key, beside the file that the key holds', () => {
  const pairs = z.record(field.file(), field.file());
  const schema = z.toJSONSchema(z.object({ pairs }));

  expect(collectFileRefs(schema, { pairs: { 'file-1': 'file-2' } })).toStrictEqual({
    files: [{ fileID: 'file-2' }, { fileID: 'file-1' }],
    pictures: [],
  });
});
