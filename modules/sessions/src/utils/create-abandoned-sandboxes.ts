import type { Logger } from '@heynixie/logger';
import type { Sandbox } from '@heynixie/sandbox';
import { removeSandboxes } from '@heynixie/sandbox';

export interface AbandonedSandboxes {
  // Marks the sandbox at once as one that no step uses or keeps again, then removes it in the
  // background, so no wait of a step or a forget depends on the removal. A failed removal is
  // logged, and the sandbox stays marked. A sandbox already marked is removed only once.
  readonly remove: (sandbox: Pick<Sandbox, 'id' | 'destroy'>) => void;

  readonly isAbandoned: (sandboxID: string) => boolean;
}

// The sandboxes of a runner whose guest's stop a step abandoned. Such a sandbox can still list
// until its removal ends, so each place that reuses or keeps a sandbox asks here first.
export function createAbandonedSandboxes(log: Logger): AbandonedSandboxes {
  const abandoned = new Set<string>();

  return {
    remove: (sandbox) => {
      if (abandoned.has(sandbox.id)) {
        return;
      }

      abandoned.add(sandbox.id);

      // removeSandboxes logs each failure and never rejects
      void removeSandboxes([sandbox], log);
    },
    isAbandoned: (sandboxID) => abandoned.has(sandboxID),
  };
}
