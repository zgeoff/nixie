import { expect, test } from 'bun:test';
import { requireSandboxSpec } from './require-sandbox-spec.ts';

test('it accepts a spec at the smallest limits', () => {
  const spec = { limits: { vcpus: 1, memoryMiB: 128, diskMiB: 1024 } };

  expect(() => {
    requireSandboxSpec(spec);
  }).not.toThrow();
});

test.each([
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
])('it refuses a spec with %s', (_name, spec, message) => {
  expect(() => {
    requireSandboxSpec(spec);
  }).toThrow(message);
});
