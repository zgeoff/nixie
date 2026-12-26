import { expect, test } from 'bun:test';
import { buildUseRecords } from './build-use-records.ts';

test('it puts the answer, the input and the end one after another in the log', () => {
  const records = buildUseRecords(4, 'dig');

  expect(records.map((record) => [record.seq, record.kind])).toStrictEqual([
    [4, 'message'],
    [5, 'tool-use-input'],
    [6, 'tool-use-ended'],
  ]);
});
