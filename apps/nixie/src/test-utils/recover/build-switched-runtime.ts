import { existsSync } from 'node:fs';
import type { SandboxRuntime } from '@heynixie/sandbox';

// The runtime, whose ping fails for as long as a file lies at the path. Everything else goes on.
export function buildSwitchedRuntime(
  runtime: SandboxRuntime,
  offPath: string | undefined,
): SandboxRuntime {
  return {
    ...runtime,
    ping: (signal) =>
      offPath !== undefined && existsSync(offPath)
        ? Promise.reject(new Error('the sandbox host does not answer'))
        : runtime.ping(signal),
  };
}
