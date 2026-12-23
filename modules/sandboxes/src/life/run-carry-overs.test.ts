import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import type { SandboxRow } from '../types.ts';
import { runCarryOvers } from './run-carry-overs.ts';

test('it moves the keys of one kind in turn, and starts another kind while a copy of the first never ends', async () => {
  const row: SandboxRow = {
    id: 'box-1',
    kind: 'study.desk',
    key: 'fern',
    state: 'ready',
    spec: { image: 'desk:1', limits: { vcpus: 1, memoryMiB: 512, diskMiB: 4096 }, network: 'none' },
    matters: true,
    isAwake: false,
    sleptAtMs: 0,
  };

  const started: string[] = [];

  const kind = {
    runCarryOver: (key: string) => {
      started.push(key);

      return new Promise<never>(() => {});
    },
  };

  const readRows = () =>
    Promise.resolve([
      row,
      { ...row, id: 'box-2', key: 'moss' },
      { ...row, id: 'box-3', kind: 'shed.bench', key: 'vise' },
    ]);

  void runCarryOvers(
    { notes: { readRows } },
    new Map([
      ['study.desk', kind],
      ['shed.bench', kind],
    ]),
    new AbortController().signal,
  );

  await waitFor(() => {
    expect(started).toStrictEqual(['fern', 'vise']);
  });
});
