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
  ['a semicolon inside a quoted value', "SELECT 'a;b' AS label", true],
  ['a semicolon inside a quoted name', 'SELECT 1 AS "a;b"', true],
  [
    'a write word inside a value in a WITH',
    "WITH item AS (SELECT 'update' AS label) SELECT * FROM item",
    true,
  ],
  ['a quote doubled inside a value', "SELECT 'it''s; done' AS label", true],
  ['a semicolon inside a comment', 'SELECT 1 -- one; two', true],
  [
    'a write word inside a block comment in a WITH',
    'WITH x AS (SELECT 1) /* delete */ SELECT * FROM x',
    true,
  ],
  ['a second statement after a quoted value', "SELECT 'a'; DELETE FROM garden_packets", false],
  [
    'a WITH that calls the replace function',
    'WITH x(v) AS (VALUES (1)) SELECT replace(v, 1, 2) FROM x',
    true,
  ],
  ['a WITH that ends in a REPLACE INTO', 'WITH x AS (SELECT 1) REPLACE INTO t VALUES (1)', false],
  ['a value with no closing quote', "SELECT 'a; DELETE FROM garden_packets", false],
])('it judges %s', (_name, text, isRead) => {
  expect(isReadStatement(text)).toBe(isRead);
});
