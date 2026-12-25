import { expect, test } from 'bun:test';
import { buildV1CorrectionsSQL } from './build-v1-corrections-sql.ts';

test('it gives each set of corrections a snapshot and a later seed', () => {
  expect(buildV1CorrectionsSQL([{ orchard: {} }, {}]).slice(2)).toStrictEqual([
    `insert into definition_snapshots values ('snapshot-1', '{"mcp":{"orchard":{}}}')`,
    "insert into definition_seeds values (1, 'snapshot-1')",
    `insert into definition_snapshots values ('snapshot-2', '{"mcp":{}}')`,
    "insert into definition_seeds values (2, 'snapshot-2')",
  ]);
});
