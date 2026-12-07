import { expect, test } from 'bun:test';
import { pickMockKeyRefusal } from './pick-mock-key-refusal';

test.each([
  { title: 'its entry key', answer: { entryKey: 'key-text' }, refusal: null },
  { title: 'another key', answer: { entryKey: 'other' }, refusal: 'KEY_MISMATCH' },
  { title: 'a PRF output', answer: { prf: { output: 'output-text' } }, refusal: 'KEY_MISMATCH' },
  {
    title: 'both fields',
    answer: { prf: { output: 'output-text' }, entryKey: 'key-text' },
    refusal: 'KEY_MISMATCH',
  },
  { title: 'neither field', answer: {}, refusal: 'KEY_MISMATCH' },
] as const)('it returns $refusal for a sealed entry asked with $title', (row) => {
  const refusal = pickMockKeyRefusal(
    { sealedEntryKey: 'sealed-text', entryKey: 'key-text' },
    row.answer,
  );

  expect(refusal).toBe(row.refusal);
});

test.each([
  { title: 'a PRF output', answer: { prf: { output: 'output-text' } }, refusal: null },
  { title: 'an entry key', answer: { entryKey: 'key-text' }, refusal: 'KEY_MISMATCH' },
  { title: 'neither field', answer: {}, refusal: 'NO_PRF' },
] as const)('it returns $refusal for any other locked entry asked with $title', (row) => {
  const refusal = pickMockKeyRefusal({ sealedEntryKey: null, entryKey: null }, row.answer);

  expect(refusal).toBe(row.refusal);
});
