import type { SandboxRuntime } from '@heynixie/sandbox';
import type { LifeRuntime } from './types.ts';

// The runtime was not asked, so nothing was made or changed.
export class RuntimeClosedError extends Error {
  override readonly name = 'RuntimeClosedError';

  constructor(reason: string) {
    super(`the sandbox host can't be used yet: ${reason}`);
  }
}

export interface RuntimeGate {
  // Refuses each call until the gate opens, then passes it on.
  readonly runtime: LifeRuntime;
  readonly readIsOpen: () => boolean;
  readonly open: (runtime: SandboxRuntime) => void;

  // Names why the gate is still closed, in each refusal from here on.
  readonly writeReason: (reason: string) => void;
}

// Stands for a runtime whose host nixie still waits for, so a sandbox asked for meanwhile fails with
// the reason.
export function createRuntimeGate(firstReason: string): RuntimeGate {
  const state: { runtime: SandboxRuntime | null; reason: string } = {
    runtime: null,
    reason: firstReason,
  };

  // The creates the closed gate refused. The host never made these, so their destroy is done.
  const refusedIDs = new Set<string>();

  const requireRuntime = (): SandboxRuntime => {
    if (state.runtime === null) {
      throw new RuntimeClosedError(state.reason);
    }

    return state.runtime;
  };

  return {
    readIsOpen: () => state.runtime !== null,
    open: (runtime) => {
      state.runtime = runtime;
    },
    writeReason: (reason) => {
      state.reason = reason;
    },
    runtime: {
      create: (id, spec, answer) => {
        if (state.runtime === null) {
          refusedIDs.add(id);
        }

        return Promise.try(() => requireRuntime().create(id, spec, answer));
      },
      open: (id, spec, answer) => Promise.try(() => requireRuntime().open(id, spec, answer)),
      sleep: (id) => Promise.try(() => requireRuntime().sleep(id)),
      destroy: async (id) => {
        if (!refusedIDs.delete(id)) {
          await requireRuntime().destroy(id);
        }
      },
    },
  };
}
