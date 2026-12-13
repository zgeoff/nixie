import type { SandboxLimits } from '../types';

// The only place in product code that holds a sandbox's memory figure. A row belongs to a role, and
// no sandbox kind or image picks one.
export const sandboxSizes = {
  conversation: { vcpus: 2, memoryMiB: 512, diskMiB: 4096 },
  systemTask: { vcpus: 1, memoryMiB: 384, diskMiB: 4096 },
  fetch: { vcpus: 1, memoryMiB: 192, diskMiB: 4096 },
  codeRun: { vcpus: 1, memoryMiB: 512, diskMiB: 4096 },
  render: { vcpus: 2, memoryMiB: 1024, diskMiB: 4096 },
  computer: { vcpus: 2, memoryMiB: 1536, diskMiB: 24_576 },

  // The loop guest holds each open request's whole input, its images included, as the frame and as
  // the provider package's request body, and 2 checks can share the sandbox.
  loop: { vcpus: 1, memoryMiB: 384, diskMiB: 4096 },
} as const satisfies Readonly<Record<string, SandboxLimits>>;

export type SandboxSizeRow = keyof typeof sandboxSizes;
