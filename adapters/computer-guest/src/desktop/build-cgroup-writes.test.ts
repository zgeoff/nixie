import { expect, test } from 'bun:test';
import { buildCgroupWrites } from './build-cgroup-writes.ts';
import { TERMINAL_MEMORY_LIMIT_BYTES } from './constants.ts';

test('it limits the terminal and every command to 512 MiB together, with no swap', () => {
  expect(buildCgroupWrites(TERMINAL_MEMORY_LIMIT_BYTES)).toStrictEqual([
    { file: 'memory.max', value: '536870912' },
    { file: 'memory.swap.max', value: '0' },
    { file: 'memory.oom.group', value: '1' },
  ]);
});
