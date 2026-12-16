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
  { text: '(SELECT 1)', statementCount: 1, firstWord: undefined },
])('it reads $statementCount statements starting with $firstWord from "$text"', (row) => {
  expect(parseStatementText(row.text)).toStrictEqual({
    statementCount: row.statementCount,
    firstWord: row.firstWord,
  });
});
