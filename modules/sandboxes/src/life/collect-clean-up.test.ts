import { expect, test } from 'bun:test';
import type { SandboxRow } from '../types.ts';
import { collectCleanUp } from './collect-clean-up.ts';

test.each<{
  name: string;
  row: Partial<SandboxRow>;
  live?: boolean;
  unused?: boolean;
  plan: 'remove' | 'idle' | 'leave';
}>([
  { name: 'a disposable one that nobody uses', row: { key: null, state: 'began' }, plan: 'remove' },
  {
    name: 'a disposable one in use',
    row: { key: null, state: 'began' },
    live: true,
    plan: 'leave',
  },
  { name: 'a persistent one cut as it was made', row: { state: 'began' }, plan: 'remove' },
  { name: 'a persistent one given up', row: { state: 'leaving' }, plan: 'remove' },
  {
    name: 'a persistent one given up while it is open',
    row: { state: 'leaving' },
    live: true,
    plan: 'remove',
  },
  { name: 'a persistent one that is closed', row: {}, plan: 'idle' },
  { name: 'a persistent one that is open', row: {}, live: true, plan: 'leave' },
  { name: 'a persistent one long unused that matters', row: {}, unused: true, plan: 'idle' },
  {
    name: "a persistent one long unused that doesn't matter",
    row: { matters: false },
    unused: true,
    plan: 'remove',
  },
])('it plans $plan for $name', (entry) => {
  const row: SandboxRow = {
    id: 'sandbox-1',
    kind: 'studio.desktop',
    key: 'main',
    state: 'ready',
    spec: {
      image: 'studio:1',
      limits: { vcpus: 1, memoryMiB: 128, diskMiB: 1024 },
      network: 'none',
    },
    matters: true,
    isAwake: false,
    sleptAtMs: 0,
    ...entry.row,
  };

  const live = entry.live === true ? [row.id] : [];

  const plan = collectCleanUp({
    rows: [row],
    live: new Set(live),
    isUnused: () => entry.unused === true,
  });

  expect(plan).toStrictEqual({
    remove: entry.plan === 'remove' ? [row.id] : [],
    idle: entry.plan === 'idle' ? [row.id] : [],
  });
});
