import { onTestFinished } from 'bun:test';
import { tmpdir } from 'node:os';
import { startProcessSandboxes } from '@heynixie/sandbox/test-utils';
import type { ProcessSandboxes } from '@heynixie/sandbox/test-utils';

// Process sandboxes that the end of the test destroys.
export function setupProcessSandboxes(): ProcessSandboxes {
  const sandboxes = startProcessSandboxes(tmpdir());

  return {
    ...sandboxes,
    create: (id, spec, answer) => {
      onTestFinished(makeDestroySandbox(sandboxes, id));

      return sandboxes.create(id, spec, answer);
    },
  };
}

// Bun 1.5 keeps each onTestFinished callback, and all it can reach, until the process ends. So the
// cleanup is made out here, where it can't reach the answer function, and through it the test's host.
function makeDestroySandbox(sandboxes: ProcessSandboxes, id: string) {
  return () => sandboxes.destroy(id);
}
