import { expect, test } from 'bun:test';
import { pickWakeLimit } from './pick-wake-limit';

test.each([
  ['no hop limit', undefined],
  ["v1's default hop limit", 20],
])('it changes nothing for %s', (_case, hopLimit) => {
  expect(pickWakeLimit(hopLimit)).toStrictEqual({ kind: 'none' });
});

test.each([1, 19, 21, 5000])('it carries a hop limit of %d as v1 set it', (hopLimit) => {
  expect(pickWakeLimit(hopLimit)).toStrictEqual({ kind: 'change', times: hopLimit });
});

test.each([
  ['0', 0],
  ['a fraction', 2.5],
  ['text', '8'],
  ['a key with no value', null],
])('it reports a hop limit of %s as unreadable', (_case, hopLimit) => {
  expect(pickWakeLimit(hopLimit)).toStrictEqual({
    kind: 'unreadable',
    detail: "it isn't a whole number above 0, so v2 keeps its own default",
  });
});
