import { expect, test } from 'bun:test';
import { collectSchemaNames } from './collect-schema-names.ts';

test('it collects every property name at any depth, in items and unions too', () => {
  const names = collectSchemaNames({
    type: 'object',
    properties: {
      bed: { type: 'object', properties: { row: { type: 'integer' } } },
      plants: {
        type: 'array',
        items: { type: 'object', properties: { name: { type: 'string' } } },
      },
      label: {
        anyOf: [{ type: 'object', properties: { colour: { type: 'string' } } }, { type: 'null' }],
      },
    },
  });

  expect([...names].toSorted()).toStrictEqual(['bed', 'colour', 'label', 'name', 'plants', 'row']);
});

test('it collects the enum options and constants a schema declares', () => {
  const names = collectSchemaNames({
    type: 'object',
    properties: {
      bed: { type: 'string', enum: ['north', 'south'] },
      kind: { type: 'string', const: 'raised' },
    },
  });

  expect([...names].toSorted()).toStrictEqual(['bed', 'kind', 'north', 'raised', 'south']);
});
