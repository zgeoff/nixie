import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parsePostedFiles } from './parse-posted-files.ts';

test.each([
  ['the files', { text: 'Two beds.', fileIDs: ['f-1', 'f-2'] }, ['f-1', 'f-2']],
  ['none', { text: 'Two beds.' }, undefined],
])('it reads %s of a message', (_name, value, files) => {
  expect(parsePostedFiles(value)).toStrictEqual(files);
});

test('it refuses files that are no list of IDs, and names the field', () => {
  expect(() => parsePostedFiles({ fileIDs: 'f-1' })).toThrowWithMessage(
    UnreadableEventError,
    'threads.delivered has no usable fileIDs',
  );
});
