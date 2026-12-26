import { expect, test } from 'bun:test';
import { isJsonObject } from './is-json-object.ts';

test.each([
  {
    title: 'a nested object of JSON values',
    value: { list: [1, 'two', null, { flag: true }] },
    isJSON: true,
  },
  { title: 'an array', value: [1, 2], isJSON: false },
  { title: 'a string', value: 'text', isJSON: false },
  { title: 'an object holding undefined', value: { field: undefined }, isJSON: false },
  { title: 'an object holding a date', value: { field: new Date(0) }, isJSON: false },
  {
    title: 'an object holding infinity',
    value: { field: Number.POSITIVE_INFINITY },
    isJSON: false,
  },
  { title: 'an object holding a function', value: { field: () => 1 }, isJSON: false },
])('it answers $isJSON for $title', (row) => {
  expect(isJsonObject(row.value)).toBe(row.isJSON);
});
