import { expect, test } from 'bun:test';
import { buildSealContext } from './build-seal-context.ts';

test.each([
  ['a payload', null, ['payload', 'e-1', 'notes.written']],
  [
    'the first attachment',
    { attachmentID: 'a-1', position: 0 },
    ['attachment', 'e-1', 'notes.written', 'a-1', '0'],
  ],
  [
    'the same attachment moved to the second slot',
    { attachmentID: 'a-1', position: 1 },
    ['attachment', 'e-1', 'notes.written', 'a-1', '1'],
  ],
])('#buildSealContext binds %s to its event, kind and slot', (_name, attachment, context) => {
  expect(buildSealContext('e-1', 'notes.written', attachment)).toStrictEqual(context);
});
