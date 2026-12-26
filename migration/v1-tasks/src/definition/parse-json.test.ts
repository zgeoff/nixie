import { expect, test } from 'bun:test';
import { parseJson } from './parse-json';

test('it reads the value a text of JSON holds, and null for any other text', () => {
  expect([parseJson('{"name":"Tides"}'), parseJson('{"name":')]).toStrictEqual([
    { name: 'Tides' },
    null,
  ]);
});
