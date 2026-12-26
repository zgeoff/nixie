import { expect, test } from 'bun:test';
import { collectSchemaNodes } from './collect-schema-nodes.ts';

test('it lists the schema and each schema under it, and no data that a value may hold', () => {
  const nodes = collectSchemaNodes({
    type: 'object',
    properties: { type: { type: 'string', enum: ['tree'], default: { type: 'shrub' } } },
    $defs: { bed: { anyOf: [{ type: 'null' }] } },
  });

  expect(nodes.map((node) => node['type'])).toStrictEqual(['object', 'string', undefined, 'null']);
});
