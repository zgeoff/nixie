import { expect, test } from 'bun:test';
import { describeUploadRefusal } from './describe-upload-refusal.ts';

test.each([
  { result: { kind: 'too-big', sentence: 'The disk is full.' }, expected: 'The disk is full.' },
  {
    result: { kind: 'not-what-it-said' },
    expected: 'A file arrived with a different size or type than expected.',
  },
  {
    result: { kind: 'unreadable' },
    expected: 'A picture could not be opened.',
  },
  { result: { kind: 'too-big' }, expected: 'A file is too big.' },
  { result: { kind: 'too-long' }, expected: 'A recording is too long.' },
  { result: { kind: 'empty' }, expected: 'A file is empty.' },
  { result: undefined, expected: 'nixie refused a file.' },
])('it says "$expected"', (row) => {
  expect(describeUploadRefusal(row.result)).toBe(row.expected);
});
