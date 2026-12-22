import { onTestFinished } from 'bun:test';
import type { SandboxAdapter, ToolTargetResolver } from '@heynixie/sandbox';
import { startProcessSandboxes } from './start-process-sandboxes.ts';

// Process sandboxes that the end of the test destroys.
export function setupProcessSandboxes(toolTarget: ToolTargetResolver): SandboxAdapter {
  const sandboxes = startProcessSandboxes(toolTarget);

  return {
    ...sandboxes,
    create: async (spec) => {
      const sandbox = await sandboxes.create(spec);

      onTestFinished(() => sandbox.destroy());

      return sandbox;
    },
  };
}
