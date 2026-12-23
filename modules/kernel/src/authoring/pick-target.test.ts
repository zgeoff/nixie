import { expect, test } from 'bun:test';
import { pickTarget } from './pick-target.ts';

test.each([
  { name: 'a plain node', node: { type: 'string' }, target: { type: 'string' } },
  { name: 'a chain of references', node: { $ref: '#/$defs/first' }, target: { type: 'number' } },
  { name: 'references that name each other', node: { $ref: '#/$defs/left' }, target: false },
])('it gives where $name ends', (row) => {
  const root = {
    $defs: {
      first: { $ref: '#/$defs/second' },
      second: { type: 'number' },
      left: { $ref: '#/$defs/right' },
      right: { $ref: '#/$defs/left' },
    },
  };

  expect(pickTarget(row.node, root)).toStrictEqual(row.target);
});
