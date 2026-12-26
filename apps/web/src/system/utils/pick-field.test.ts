import { expect, test } from 'bun:test';
import { pickField } from './pick-field.ts';

test.each([
  ['a field the object holds', { kind: 'refused' }, 'kind', 'refused'],
  ['a field the object lacks', { kind: 'refused' }, 'code', undefined],
  ['a value that is no object', 'fern', 'kind', undefined],
  ['null', null, 'kind', undefined],
])('it reads %s', (_case, value, key, expected) => {
  expect(pickField(value, key)).toBe(expected);
});
