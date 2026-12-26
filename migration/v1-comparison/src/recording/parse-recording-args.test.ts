import { expect, test } from 'bun:test';
import { parseRecordingArgs } from './parse-recording-args.ts';

test.each([
  [['../v1'], { kind: 'valid', checkout: '../v1', isCheck: false }],
  [['../v1', '--check'], { kind: 'valid', checkout: '../v1', isCheck: true }],
  [['--check', '../v1'], { kind: 'valid', checkout: '../v1', isCheck: true }],
] as const)('it reads %p', (args, expected) => {
  expect(parseRecordingArgs(args)).toStrictEqual(expected);
});

test.each([
  [[], 'Name one v1 checkout. Usage: bun run comparison:record-v1 <v1-checkout> [--check]'],
  [
    ['../v1', '../v2'],
    'Name one v1 checkout. Usage: bun run comparison:record-v1 <v1-checkout> [--check]',
  ],
  [
    ['../v1', '--write'],
    'Unknown option --write. Usage: bun run comparison:record-v1 <v1-checkout> [--check]',
  ],
] as const)('it refuses %p with the usage', (args, message) => {
  expect(parseRecordingArgs(args)).toStrictEqual({ kind: 'invalid', message });
});
