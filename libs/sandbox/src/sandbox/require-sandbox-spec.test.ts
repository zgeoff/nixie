import { expect, test } from 'bun:test';
import type { SandboxSpec } from '../types.ts';
import { requireSandboxSpec } from './require-sandbox-spec.ts';

test('it accepts a spec at the smallest limits', () => {
  const spec: SandboxSpec = {
    image: 'nixie-guest',
    owner: 'model-guest',
    limits: { vcpus: 1, memoryMiB: 128, diskMiB: 1024 },
    toolRoute: true,
  };

  expect(() => {
    requireSandboxSpec(spec);
  }).not.toThrow();
});

test.each([
  ['an owner with a colon', { owner: 'code_run:call-1' }, 'a sandbox owner is 1 to 63'],
  ['an owner in capitals', { owner: 'Garden' }, 'a sandbox owner is 1 to 63'],
  ['an empty owner', { owner: '' }, 'a sandbox owner is 1 to 63'],
  ['an owner of 64 characters', { owner: 'a'.repeat(64) }, 'a sandbox owner is 1 to 63'],
  [
    'no vCPU',
    { limits: { vcpus: 0, memoryMiB: 128, diskMiB: 1024 } },
    'a whole number of vCPUs of 1 or more, not 0',
  ],
  [
    'memory under 128 MiB',
    { limits: { vcpus: 1, memoryMiB: 64, diskMiB: 1024 } },
    'at least 128 MiB of memory, not 64',
  ],
  [
    'a disk under 1024 MiB',
    { limits: { vcpus: 1, memoryMiB: 128, diskMiB: 64 } },
    'at least 1024 MiB of disk, not 64',
  ],
])('it refuses a spec with %s', (_name, change, message) => {
  const spec: SandboxSpec = {
    image: 'nixie-guest',
    owner: 'garden',
    limits: { vcpus: 1, memoryMiB: 128, diskMiB: 1024 },
    toolRoute: false,
    ...change,
  };

  expect(() => {
    requireSandboxSpec(spec);
  }).toThrow(message);
});
