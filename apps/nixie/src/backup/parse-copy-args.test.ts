import { expect, test } from 'bun:test';
import { parseCopyArgs } from './parse-copy-args.ts';

test.each([
  { args: ['--to', 'saved'], parsed: { kind: 'backup', to: 'saved' } },
  { args: ['--to=saved'], parsed: { kind: 'backup', to: 'saved' } },
  { args: [], parsed: { kind: 'usage' } },
  { args: ['--to'], parsed: { kind: 'usage' } },
  { args: ['--to', ''], parsed: { kind: 'usage' } },
  { args: ['saved'], parsed: { kind: 'usage' } },
  { args: ['--to', 'saved', '--yes'], parsed: { kind: 'usage' } },
  { args: ['--from', 'saved'], parsed: { kind: 'usage' } },
  { args: ['--to', 'saved', '--config', 'nixie.toml'], parsed: { kind: 'usage' } },
])('#parseCopyArgs reads backup $args', (row) => {
  expect(parseCopyArgs('backup', row.args)).toStrictEqual(row.parsed);
});

test.each([
  { args: ['--from', 'saved'], parsed: { kind: 'restore', from: 'saved', isConfirmed: false } },
  {
    args: ['--from', 'saved', '--yes'],
    parsed: { kind: 'restore', from: 'saved', isConfirmed: true },
  },
  {
    args: ['--yes', '--from=saved'],
    parsed: { kind: 'restore', from: 'saved', isConfirmed: true },
  },
  { args: ['--yes'], parsed: { kind: 'usage' } },
  { args: ['--from', ''], parsed: { kind: 'usage' } },
  { args: ['--from', 'saved', '--to', 'other'], parsed: { kind: 'usage' } },
  { args: ['--from', 'saved', 'extra'], parsed: { kind: 'usage' } },
])('#parseCopyArgs reads restore $args', (row) => {
  expect(parseCopyArgs('restore', row.args)).toStrictEqual(row.parsed);
});
