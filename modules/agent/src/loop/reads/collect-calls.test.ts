import { expect, test } from 'bun:test';
import { buildUseRecords } from '../test-utils/build-use-records.ts';
import { collectCalls } from './collect-calls.ts';

test('it gives each end to the newest use of an ID that two answers share', () => {
  const first = buildUseRecords(1, 'dig');
  const second = buildUseRecords(4, 'plant');

  expect(collectCalls([...first, ...second])).toStrictEqual([
    { name: 'dig', input: first[1], ended: first[2] },
    { name: 'plant', input: second[1], ended: second[2] },
  ]);
});

test('it leaves out the tool that ends a turn in silence', () => {
  expect(collectCalls(buildUseRecords(1, 'turn_end_silently'))).toStrictEqual([]);
});
