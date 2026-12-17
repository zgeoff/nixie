import type { SandboxLimits } from '../types';

// The only place in product code that holds a sandbox's memory figure. A row belongs to a role, and
// no sandbox kind or image picks one.
export const sandboxSizes = {
  fetch: { vcpus: 1, memoryMiB: 192, diskMiB: 4096 },
  codeRun: { vcpus: 1, memoryMiB: 512, diskMiB: 4096 },
  render: { vcpus: 2, memoryMiB: 1024, diskMiB: 4096 },
  computer: { vcpus: 2, memoryMiB: 1536, diskMiB: 24_576 },

  // The guest holds each open request's input several times over, its images included, and 2
  // checks can share the sandbox. Its memory group gets about 94 MiB less than this figure, and a
  // request of six 2.7 MB images needs more than 290 MiB.
  loop: { vcpus: 1, memoryMiB: 512, diskMiB: 4096 },
} as const satisfies Readonly<Record<string, SandboxLimits>>;

export type SandboxSizeRow = keyof typeof sandboxSizes;
