import { expect, test } from 'bun:test';
import { parseHistoryInput } from './build-history-operations';

test.each([
  { name: 'a limit of 0', input: { afterSequence: 0, limit: 0 } },
  { name: 'a limit of 101', input: { afterSequence: 0, limit: 101 } },
  { name: 'a limit that is not whole', input: { afterSequence: 0, limit: 1.5 } },
  { name: 'a limit that is a string', input: { afterSequence: 0, limit: '5' } },
])('#parseHistoryInput refuses $name', (row) => {
  expect(parseHistoryInput(row.input)).toStrictEqual({
    kind: 'invalid',
    issue: 'set limit to a whole number from 1 to 100',
  });
});

test.each([
  { name: 'a negative afterSequence', input: { afterSequence: -1, limit: 5 } },
  { name: 'an afterSequence that is not whole', input: { afterSequence: 0.5, limit: 5 } },
])('#parseHistoryInput refuses $name', (row) => {
  expect(parseHistoryInput(row.input)).toStrictEqual({
    kind: 'invalid',
    issue: 'set afterSequence to a whole number, 0 or more',
  });
});

test.each([
  { name: 'an input with no limit', input: { afterSequence: 0 } },
  {
    name: 'an input with an extra field',
    input: { afterSequence: 0, limit: 5, kind: 'owner_message' },
  },
  { name: 'null', input: null },
])('#parseHistoryInput refuses $name', (row) => {
  expect(parseHistoryInput(row.input)).toStrictEqual({
    kind: 'invalid',
    issue: 'send { afterSequence, limit }',
  });
});

test.each([
  { name: 'the first page', input: { afterSequence: 0, limit: 1 } },
  { name: 'the largest page', input: { afterSequence: 12, limit: 100 } },
])('#parseHistoryInput takes $name', (row) => {
  expect(parseHistoryInput(row.input)).toStrictEqual({ kind: 'valid', input: row.input });
});
