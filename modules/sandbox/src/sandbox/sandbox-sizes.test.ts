import { expect, test } from 'bun:test';
import type { SandboxLimits } from '../types';
import { sandboxSizes } from './sandbox-sizes';

test('it holds the fetch row', () => {
  expect(sandboxSizes.fetch).toStrictEqual({ vcpus: 1, memoryMiB: 192, diskMiB: 4096 });
});

test('it holds the computer row', () => {
  expect(sandboxSizes.computer).toStrictEqual({ vcpus: 2, memoryMiB: 1536, diskMiB: 24_576 });
});

test('it holds the loop row', () => {
  expect(sandboxSizes.loop).toStrictEqual({ vcpus: 1, memoryMiB: 512, diskMiB: 4096 });
});

test('it gives every row an even memory figure of 128 MiB or more', () => {
  const rows = Object.values(sandboxSizes);

  expect(rows).toSatisfyAll(
    (row: SandboxLimits) => row.memoryMiB % 2 === 0 && row.memoryMiB >= 128,
  );
});
