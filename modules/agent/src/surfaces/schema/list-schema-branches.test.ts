import { expect, test } from 'bun:test';
import { listSchemaBranches } from './list-schema-branches.ts';

test('it lists the branches of an anyOf and of a oneOf', () => {
  const branches = listSchemaBranches({
    anyOf: [{ type: 'string' }, { type: 'null' }],
    oneOf: [{ type: 'number' }],
  });

  expect(branches).toStrictEqual([{ type: 'string' }, { type: 'null' }, { type: 'number' }]);
});

test('it lists none for a schema with no choice', () => {
  expect(listSchemaBranches({ type: 'string' })).toStrictEqual([]);
});
