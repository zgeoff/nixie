import { expect, test } from 'bun:test';
import { parseCopyName } from './parse-copy-name.ts';

test.each([
  { name: 'nixie.db.schema-12', expected: { ran: 12, taken: 1 } },
  { name: 'nixie.db.schema-12-3', expected: { ran: 12, taken: 3 } },
  { name: 'nixie.db.schema-12.partial', expected: null },
  { name: 'nixie.db.schema-12-3-4', expected: null },
  { name: 'other.db.schema-12', expected: null },
  { name: 'nixie.db', expected: null },
])('it reads $name as $expected', (row) => {
  expect(parseCopyName('nixie.db', row.name)).toStrictEqual(row.expected);
});
