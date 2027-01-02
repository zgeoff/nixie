import { expect, test } from 'bun:test';
import { z } from 'zod';
import { buildGrantMigration } from './build-grant-migration.ts';

test.each([
  ['{"operations":["shed.read"],"onlyUses":[]}', { operations: [], onlyUses: [] }],
  [
    '{"withheld":["shed.read"],"followed":{"kind":"path","operations":["shed.read"]}}',
    { withheld: ['shed.show', 'shed.count'], followed: { kind: 'path', operations: [] } },
  ],
  [
    '{"operations":null,"ceiling":{"kind":"yard","withheld":["shed.read"]}}',
    { operations: null, ceiling: { kind: 'yard', withheld: ['shed.show', 'shed.count'] } },
  ],
  ['{"operations":["yard.go"],"ceiling":null}', { operations: ['yard.go'], ceiling: null }],
] as const)('it narrows the earlier thread grant in %s', (old, expected) => {
  const clear = z.record(z.string(), z.json()).parse(JSON.parse(old));

  const migration = buildGrantMigration({
    name: 'split-shed',
    convert: (given) => ({
      operations: given.filter((value) => value !== 'shed.read'),
      blocked: given.flatMap((value) =>
        value === 'shed.read' ? ['shed.show', 'shed.count'] : [value],
      ),
    }),
  });

  expect(migration.up({ clear, payload: null })).toStrictEqual({ clear: expected, payload: null });
});
