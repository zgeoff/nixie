import { expect, test } from 'bun:test';
import { parseExportArgs } from './parse-export-args.ts';

test.each([
  { args: ['--to', 'log.db'], parsed: { kind: 'export', to: 'log.db' } },
  { args: ['--to=log.db'], parsed: { kind: 'export', to: 'log.db' } },
  { args: [], parsed: { kind: 'usage' } },
  { args: ['--to'], parsed: { kind: 'usage' } },
  { args: ['--to', ''], parsed: { kind: 'usage' } },
  { args: ['log.db'], parsed: { kind: 'usage' } },
  { args: ['--to', 'log.db', 'now'], parsed: { kind: 'usage' } },
  { args: ['--to', 'log.db', '--kind', 'rules.changed'], parsed: { kind: 'usage' } },
])('it reads export $args', (row) => {
  expect(parseExportArgs(row.args)).toStrictEqual(row.parsed);
});
