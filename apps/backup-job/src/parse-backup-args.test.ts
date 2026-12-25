import { expect, test } from 'bun:test';
import { parseBackupArgs } from './parse-backup-args.ts';

test.each<[argv: readonly string[], expected: ReturnType<typeof parseBackupArgs>]>([
  [['run'], { command: 'run' }],
  [['loop'], { command: 'loop' }],
  [['snapshots'], { command: 'snapshots' }],
  [['fetch', '--to', 'spare'], { command: 'fetch', to: 'spare', dataSnapshotID: null }],
  [
    ['fetch', '--data-snapshot', 'd1', '--to', 'spare'],
    { command: 'fetch', to: 'spare', dataSnapshotID: 'd1' },
  ],
  [[], null],
  [['run', '--now'], null],
  [['fetch'], null],
  [['fetch', '--to'], null],
  [['fetch', '--to', '--data-snapshot'], null],
  [['fetch', '--to', 'spare', '--to', 'other'], null],
  [['loop', '--every', '5'], null],
  [['snapshots', '--json'], null],
  [['prune'], null],
])('it reads %j', (argv, expected) => {
  expect(parseBackupArgs(argv)).toStrictEqual(expected);
});
