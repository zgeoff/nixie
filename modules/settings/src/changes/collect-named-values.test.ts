import { expect, test } from 'bun:test';
import { collectNamedValues } from './collect-named-values.ts';

test.each([
  ['a named key', { zone: 'UTC' }, { zone: 'UTC' }, { zone: 'UTC' }],
  ['a key given as undefined', { zone: undefined }, { zone: undefined }, {}],
  [
    'a default the schema filled in',
    { shade: true },
    { shade: true, zone: 'UTC' },
    { shade: true },
  ],
  [
    'a default under a name that every object has',
    { shade: true },
    { shade: true, constructor: 'fern' },
    { shade: true },
  ],
  ['a patch that is no object', 'shade', { zone: 'UTC' }, {}],
])('it keeps only the named values for %s', (_name, patch, parsed, expected) => {
  expect(collectNamedValues(patch, parsed)).toStrictEqual(expected);
});
