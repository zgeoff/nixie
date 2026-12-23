import { expect, test } from 'bun:test';
import { formatShape } from './format-shape.ts';

test.each([
  { value: null, expected: 'null' },
  { value: 'tulips', expected: 'string' },
  { value: 4, expected: 'number' },
  { value: true, expected: 'boolean' },
  { value: [], expected: '[]' },
  { value: [1, 'a', 2], expected: '[number|string]' },
  { value: {}, expected: '{}' },
  { value: { depthCm: 4, bed: { name: 'north' } }, expected: '{bed:{name:string},depthCm:number}' },
  { value: [{ cm: 1 }, { km: 1 }, { cm: 2 }], expected: '[{cm:number}|{km:number}]' },
  { value: { 'a:b': 1 }, expected: '{"a:b":number}' },
])('it writes $value as $expected', (row) => {
  expect(formatShape(row.value, 'payload', [])).toStrictEqual(row.expected);
});

test('it writes keys that are data as one key, with each distinct shape under them', () => {
  const value = { byBed: { north: { seeds: 2 }, south: { seeds: 9 }, east: null }, count: 3 };

  expect(formatShape(value, 'payload', ['payload.byBed'])).toStrictEqual(
    '{byBed:{*:null|{seeds:number}},count:number}',
  );
});

test('it writes a value that is data all the way down as one star, in each item of a list', () => {
  const value = {
    tools: [
      { name: 'dig', input: { depthCm: 4 } },
      { name: 'rest', input: null },
    ],
  };

  expect(formatShape(value, 'payload', ['payload.tools.input.**'])).toStrictEqual(
    '{tools:[{input:*,name:string}]}',
  );
});
