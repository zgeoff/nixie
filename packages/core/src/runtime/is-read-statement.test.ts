import { expect, test } from 'bun:test';
import { isReadStatement } from './is-read-statement.ts';

test.each([
  ['a SELECT', 'SELECT * FROM garden_packets', true],
  ['a lowercase select with a trailing semicolon', 'select count(*) from garden_packets;', true],
  ['a WITH that reads', 'WITH ripe AS (SELECT * FROM garden_packets) SELECT * FROM ripe', true],
  ['a VALUES', 'VALUES (1)', true],
  ['an INSERT', "INSERT INTO garden_packets VALUES ('a', 'bean', 'x')", false],
  ['a DELETE', 'DELETE FROM garden_packets', false],
  ['a WITH that deletes', 'WITH old AS (SELECT 1) DELETE FROM garden_packets', false],
  ['two statements', 'SELECT 1; DELETE FROM garden_packets', false],
  ['a PRAGMA', 'PRAGMA query_only = 0', false],
  ['an ATTACH', "ATTACH 'other.db' AS other", false],
])('it judges %s', (_name, text, isRead) => {
  expect(isReadStatement(text)).toBe(isRead);
});
