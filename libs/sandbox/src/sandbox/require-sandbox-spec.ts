import type { RuntimeSpec } from '../types.ts';

// impd owns these floors, the smallest guest it boots; every runtime holds a spec to them, so a
// test sandbox refuses what impd would. Change them when impd's change.
export const MIN_MEMORY_MIB = 128;
export const MIN_DISK_MIB = 1024;

// Throws with the field to fix, before the adapter starts anything.
export function requireSandboxSpec(spec: Pick<RuntimeSpec, 'limits'>): void {
  if (!Number.isInteger(spec.limits.vcpus) || spec.limits.vcpus < 1) {
    throw new Error(
      `a sandbox needs a whole number of vCPUs of 1 or more, not ${String(spec.limits.vcpus)}`,
    );
  }

  if (spec.limits.memoryMiB < MIN_MEMORY_MIB) {
    throw new Error(
      `a sandbox needs at least ${String(MIN_MEMORY_MIB)} MiB of memory, not ${String(spec.limits.memoryMiB)}`,
    );
  }

  if (spec.limits.diskMiB < MIN_DISK_MIB) {
    throw new Error(
      `a sandbox needs at least ${String(MIN_DISK_MIB)} MiB of disk, not ${String(spec.limits.diskMiB)}`,
    );
  }
}
