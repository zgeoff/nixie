import { sandboxes } from '@heynixie/sandboxes';

export type DrawSandboxes = ReturnType<typeof createDrawSandboxes>;

const LIMITS = { vcpus: 1, memoryMiB: 1024, diskMiB: 1024 } as const;

// Where a picture is drawn and a package is unpacked: one sandbox at a time, with no network, that goes
// after one use.
export function createDrawSandboxes(image: string) {
  return sandboxes.disposable({ name: 'draw', image, limits: LIMITS, slots: 1 });
}
