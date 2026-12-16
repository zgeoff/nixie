import { expect, test } from 'bun:test';
import { parseStatementText } from './parse-statement-text.ts';
import { pickStatementRefusal } from './pick-statement-refusal.ts';

test.each([
  { text: 'SELECT 1; SELECT 2', refusal: 'a call runs exactly one statement' },
  {
    text: 'begin immediate',
    refusal: 'transaction control goes through transaction and savepoint',
  },
  { text: 'RELEASE demo', refusal: 'transaction control goes through transaction and savepoint' },
  {
    text: "ATTACH DATABASE ':memory:' AS scratch",
    refusal: 'a call cannot attach or detach a database',
  },
  { text: 'detach scratch', refusal: 'a call cannot attach or detach a database' },
  {
    text: 'CREATE TEMP TABLE demo_scratch (id TEXT)',
    refusal: 'a call cannot create a temporary object',
  },
  {
    text: 'create temporary view demo_v AS SELECT 1',
    refusal: 'a call cannot create a temporary object',
  },
  {
    text: 'CREATE TEMP TRIGGER demo_t AFTER INSERT ON demo_items BEGIN SELECT 1; END',
    refusal: 'a call cannot create a temporary object',
  },
  {
    text: 'CREATE TABLE temp.demo_scratch (id TEXT)',
    refusal: 'a call cannot create a temporary object',
  },
  {
    text: 'CREATE INDEX IF NOT EXISTS "temp".demo_i ON demo_items (id)',
    refusal: 'a call cannot create a temporary object',
  },
  {
    text: 'CREATE VIRTUAL TABLE demo_search USING fts5(body)',
    refusal: 'a call cannot create a virtual table, whose index may keep erased content',
  },
  { text: 'PRAGMA secure_delete = OFF', refusal: 'a call may only read a pragma' },
  { text: 'PRAGMA main.secure_delete=0', refusal: 'a call may only read a pragma' },
  { text: 'PRAGMA synchronous(0)', refusal: 'a call may only read a pragma' },
  { text: 'PRAGMA writable_schema', refusal: 'a call may only read a pragma' },
  { text: 'PRAGMA optimize', refusal: 'a call may only read a pragma' },
  { text: 'PRAGMA wal_checkpoint(TRUNCATE)', refusal: 'a call may only read a pragma' },
  { text: 'PRAGMA', refusal: 'a call may only read a pragma' },
  {
    text: 'DELETE FROM storage_revisions',
    refusal: 'only the migration runner writes the storage_ tables',
  },
  {
    text: 'INSERT INTO "storage_revisions" (owner) VALUES (?)',
    refusal: 'only the migration runner writes the storage_ tables',
  },
  {
    text: 'CREATE TRIGGER demo_t AFTER INSERT ON demo_items BEGIN DELETE FROM [storage_revisions]; END',
    refusal: 'only the migration runner writes the storage_ tables',
  },
  {
    text: 'DROP TABLE storage_revisions',
    refusal: 'only the migration runner writes the storage_ tables',
  },
])('it refuses "$text"', (row) => {
  expect(pickStatementRefusal(parseStatementText(row.text), { isLedgerWrite: false })).toBe(
    row.refusal,
  );
});

test.each([
  'SELECT $tag(a;b) AS value',
  'SELECT owner, name FROM storage_revisions',
  "SELECT 'delete from storage_revisions' AS note",
  'CREATE TABLE demo_items (id TEXT PRIMARY KEY)',
  'CREATE TABLE main.demo_weather (temp REAL)',
  'CREATE TRIGGER demo_t AFTER INSERT ON demo_items BEGIN SELECT 1; END',
  'PRAGMA secure_delete',
  'PRAGMA main.journal_mode',
  'PRAGMA table_info(demo_items)',
  "PRAGMA index_list('demo_items')",
  'PRAGMA foreign_key_check',
  'EXPLAIN COMMIT',
])('it lets "%s" run', (text) => {
  expect(pickStatementRefusal(parseStatementText(text), { isLedgerWrite: false })).toBeUndefined();
});

test('it lets the migration runner write the storage_ tables', () => {
  const statement = parseStatementText('INSERT INTO storage_revisions (owner) VALUES (?)');

  expect(pickStatementRefusal(statement, { isLedgerWrite: true })).toBeUndefined();
});

test('it keeps every other refusal for the migration runner', () => {
  const statement = parseStatementText('PRAGMA secure_delete = OFF');

  expect(pickStatementRefusal(statement, { isLedgerWrite: true })).toBe(
    'a call may only read a pragma',
  );
});
