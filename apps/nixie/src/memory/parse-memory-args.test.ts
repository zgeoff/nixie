import { expect, test } from 'bun:test';
import { parseMemoryArgs } from './parse-memory-args.ts';
import type { MemoryArgs, MemoryCommandName } from './parse-memory-args.ts';

test.each<[MemoryCommandName, readonly string[], MemoryArgs]>([
  ['memory-show', ['mem_beans'], { kind: 'show', itemID: 'mem_beans' }],
  [
    'memory-edit',
    ['mem_beans@2', '--text', 'Likes jazz'],
    { kind: 'edit', itemID: 'mem_beans', version: 2, text: 'Likes jazz' },
  ],
  ['memory-retire', ['mem_beans@12'], { kind: 'retire', itemID: 'mem_beans', version: 12 }],
  ['memory-restore', ['mem_beans@3'], { kind: 'restore', itemID: 'mem_beans', version: 3 }],
  ['memory-forget', ['a@b@4'], { kind: 'forget', itemID: 'a@b', version: 4 }],
  ['memory-pin', ['mem_beans'], { kind: 'pin', itemID: 'mem_beans', isPinned: true }],
  ['memory-unpin', ['mem_beans'], { kind: 'pin', itemID: 'mem_beans', isPinned: false }],
  ['reset', ['--only', 'memories'], { kind: 'forget-all', isConfirmed: false }],
  ['reset', ['--only', 'memories', '--yes'], { kind: 'forget-all', isConfirmed: true }],
])('it reads %s %j', (command, args, expected) => {
  expect(parseMemoryArgs(command, args)).toStrictEqual(expected);
});

test.each<[MemoryCommandName, readonly string[]]>([
  ['memory-show', []],
  ['memory-show', ['mem_beans', 'mem_peas']],
  ['memory-show', ['mem_beans', '--text', 'Likes jazz']],
  ['memory-edit', ['mem_beans@', '--text', 'Likes jazz']],
  ['memory-edit', ['mem_beans@2']],
  ['memory-edit', ['mem_beans@2', '--text', '']],
  ['memory-retire', ['mem_beans@0x2']],
  ['memory-restore', ['mem_beans@ 2']],
  ['memory-forget', ['mem_beans']],
  ['memory-forget', ['@2']],
  ['reset', []],
  ['reset', ['--yes']],
  ['reset', ['--only', 'conversations', '--yes']],
])('it refuses %s %j as a usage mistake', (command, args) => {
  expect(parseMemoryArgs(command, args)).toStrictEqual({ kind: 'usage' });
});
