import { tmpdir } from 'node:os';
import { startProcessSandboxes } from '@heynixie/sandbox/test-utils';
import type { ProcessSandboxes } from '@heynixie/sandbox/test-utils';
import { registerTestCleanup } from '@zgeoff/testing';

// Process sandboxes that the end of the test destroys.
export function setupProcessSandboxes(owner?: AsyncDisposableStack): ProcessSandboxes {
  const sandboxes = startProcessSandboxes(tmpdir());

  // Reserve the runtime's place before the host starts. Even a guest created during shutdown
  // must outlive the host that uses it.
  const guests = new AsyncDisposableStack();

  if (owner === undefined) {
    registerTestCleanup(() => guests.disposeAsync());
  } else {
    owner.use(guests);
  }

  return {
    ...sandboxes,
    create: (id, spec, answer) => {
      guests.defer(makeDestroySandbox(sandboxes, id));

      return sandboxes.create(id, spec, answer);
    },
  };
}

// Keep the answer and the host it reaches out of the callback.
function makeDestroySandbox(sandboxes: ProcessSandboxes, id: string) {
  return () => sandboxes.destroy(id);
}
