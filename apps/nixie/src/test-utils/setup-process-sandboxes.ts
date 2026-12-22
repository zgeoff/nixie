import { onTestFinished } from 'bun:test';
import { tmpdir } from 'node:os';
import { startProcessSandboxes } from './start-process-sandboxes.ts';
import type { ProcessSandboxes } from './start-process-sandboxes.ts';

// Process sandboxes that the end of the test destroys.
export function setupProcessSandboxes(): ProcessSandboxes {
  const sandboxes = startProcessSandboxes(tmpdir());

  return {
    ...sandboxes,
    create: (id, spec, answer) => {
      onTestFinished(() => sandboxes.destroy(id));

      return sandboxes.create(id, spec, answer);
    },
  };
}
