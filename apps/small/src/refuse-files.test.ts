import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { refuseFiles } from './refuse-files.ts';

test.each([
  ['lets a message with no file go', { text: 'the ferns' }, null],
  ['lets an empty list of files go', { text: 'the ferns', files: [] }, null],
  [
    'refuses a message for its first file',
    { text: 'the ferns', files: ['fern-1', 'fern-2'] },
    { kind: 'no-file', fileID: 'fern-1' },
  ],
] as const)('it %s', (_name, value, refused) => {
  const message = z.object({ text: z.string(), files: z.array(field.file()).optional() });

  expect(refuseFiles({ schema: z.toJSONSchema(message), value })).toStrictEqual(refused);
});
