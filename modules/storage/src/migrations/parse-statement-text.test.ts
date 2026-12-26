import { expect, test } from 'bun:test';
import { parseStatementText } from './parse-statement-text.ts';

test.each([
  { text: 'SELECT 1', statementCount: 1, firstWord: 'SELECT' },
  { text: 'SELECT 1;', statementCount: 1, firstWord: 'SELECT' },
  { text: 'SELECT 1;  ;\n-- trailing comment\n', statementCount: 1, firstWord: 'SELECT' },
  { text: 'SELECT 1; COMMIT', statementCount: 2, firstWord: 'SELECT' },
  { text: 'SELECT \'a;b\', "c;d", `e;f`, [g;h]', statementCount: 1, firstWord: 'SELECT' },
  { text: "SELECT 'it''s; fine'", statementCount: 1, firstWord: 'SELECT' },
  { text: 'SELECT 1 /* ; */ -- ;\n', statementCount: 1, firstWord: 'SELECT' },
  { text: '  /* lead */ -- lead\n begin immediate', statementCount: 1, firstWord: 'BEGIN' },
  { text: 'end', statementCount: 1, firstWord: 'END' },
  { text: 'rollback to demo', statementCount: 1, firstWord: 'ROLLBACK' },
  {
    text: 'CREATE TRIGGER t AFTER INSERT ON x BEGIN SELECT 1; SELECT 2; END',
    statementCount: 1,
    firstWord: 'CREATE',
  },
  {
    text: 'CREATE TEMP TRIGGER t AFTER INSERT ON x BEGIN SELECT 1; END;',
    statementCount: 1,
    firstWord: 'CREATE',
  },
  {
    text: 'CREATE TRIGGER t AFTER INSERT ON x BEGIN SELECT 1; END; DROP TABLE y',
    statementCount: 2,
    firstWord: 'CREATE',
  },
  {
    text: 'CREATE TABLE a (id TEXT); CREATE TABLE b (id TEXT)',
    statementCount: 2,
    firstWord: 'CREATE',
  },
  { text: 'EXPLAIN COMMIT', statementCount: 1, firstWord: 'EXPLAIN' },
  { text: '', statementCount: 0, firstWord: undefined },
  { text: ' ; ', statementCount: 0, firstWord: undefined },
  { text: '(SELECT 1)', statementCount: 1, firstWord: '(' },
  { text: 'SELECT $tag(a;b) AS value', statementCount: 1, firstWord: 'SELECT' },
  { text: 'SELECT :tag::sub(x;y), @name, #other', statementCount: 1, firstWord: 'SELECT' },
  { text: 'SELECT $tag(a; b) AS value', statementCount: 1, firstWord: 'SELECT' },
])('it reads $statementCount statements, the first token $firstWord, from "$text"', (row) => {
  const parsed = parseStatementText(row.text);

  expect({ statementCount: parsed.statementCount, firstWord: parsed.leading[0] }).toStrictEqual({
    statementCount: row.statementCount,
    firstWord: row.firstWord,
  });
});

test('it reads the leading tokens and every name, leaving strings and parameters out of the names', () => {
  expect(parseStatementText(`PRAGMA main.table_info('x'); -- note`)).toStrictEqual({
    statementCount: 1,
    leading: ['PRAGMA', 'MAIN', '.', 'TABLE_INFO', '(', "'", ')'],
    names: ['PRAGMA', 'MAIN', 'TABLE_INFO'],
    qualifiers: ['MAIN'],
  });
});

test('it reads quoted names without their quotes', () => {
  expect(
    parseStatementText('DELETE FROM "storage_""odd" WHERE [a b] = `c` AND d = $e').names,
  ).toStrictEqual(['DELETE', 'FROM', 'STORAGE_"ODD', 'WHERE', 'A B', 'C', 'AND', 'D']);
});
