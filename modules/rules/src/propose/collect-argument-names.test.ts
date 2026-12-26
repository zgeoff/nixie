import { expect, test } from 'bun:test';
import { collectArgumentNames } from './collect-argument-names.ts';

test.each([
  {
    title: 'an object',
    schema: {
      type: 'object',
      properties: { to: { type: 'string' }, copies: { properties: { count: {} } } },
      required: ['to'],
    },
    names: ['to', 'copies'],
  },
  {
    title: 'every branch of a union, each once',
    schema: {
      oneOf: [
        { properties: { kind: { const: 'add' }, name: {} } },
        { properties: { kind: { const: 'drop' }, force: {} } },
      ],
    },
    names: ['kind', 'name', 'force'],
  },
  { title: 'an input with no arguments', schema: { type: 'object' }, names: [] },
])('it names the top-level arguments of $title', (row) => {
  expect(collectArgumentNames(row.schema)).toStrictEqual(row.names);
});
