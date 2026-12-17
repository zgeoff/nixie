import { CODE_RUN_OWNER } from '@heynixie/code';
import type { ImpSandboxes } from '@heynixie/sandbox-imp';
import { MODEL_GUEST_OWNER } from './start-model-sandboxes.ts';

export interface HostSandboxes {
  // One host's share of a runtime that other hosts may use too. Each create waits until claim names
  // the installation, and each owner label carries its ID.
  readonly sandboxes: ImpSandboxes;

  // Names the installation whose writer lock this host holds, removes the sandboxes its own last run
  // left, counts them, and lets the creates go ahead.
  readonly claim: (installationID: string) => Promise<number>;

  // Refuses each create, waiting or to come, of a host that stops before it claims.
  readonly close: () => void;
}

interface ClaimState {
  installationID: string | null;
  isClosed: boolean;
  readonly waiting: PromiseWithResolvers<string>[];
}

const HOST_OWNERS = [MODEL_GUEST_OWNER, CODE_RUN_OWNER];
const STOPPED_BEFORE_CLAIM = 'nixie stopped before it held the store, so it runs no sandbox';

// The sandboxes of one host on a runtime shared by others, such as two nixie installs on one impd.
// A host removes only sandboxes labelled with its own installation, and only once it holds the
// store, so neither a second start of the same store nor another store's host removes a live one.
export function buildHostSandboxes(shared: ImpSandboxes): HostSandboxes {
  const state: ClaimState = { installationID: null, isClosed: false, waiting: [] };

  const readOwner = async (owner: string): Promise<string> => {
    const installationID = await readInstallationID(state);

    return `${owner}-${installationID}`;
  };

  return {
    sandboxes: {
      addImage: shared.addImage,
      checkRuntime: shared.checkRuntime,
      create: async (spec) => {
        const owner = await readOwner(spec.owner);

        return shared.create({ ...spec, owner });
      },
      removeOwned: async (owner) => {
        const labelled = await readOwner(owner);

        return shared.removeOwned(labelled);
      },
    },
    claim: async (installationID) => {
      let removed = 0;

      for (const owner of HOST_OWNERS) {
        removed += await shared.removeOwned(`${owner}-${installationID}`);
      }

      state.installationID = installationID;

      for (const waiter of state.waiting.splice(0)) {
        waiter.resolve(installationID);
      }

      return removed;
    },
    close: () => {
      state.isClosed = true;

      for (const waiter of state.waiting.splice(0)) {
        waiter.reject(new Error(STOPPED_BEFORE_CLAIM));
      }
    },
  };
}

function readInstallationID(state: ClaimState): Promise<string> {
  if (state.installationID !== null) {
    return Promise.resolve(state.installationID);
  }

  if (state.isClosed) {
    return Promise.reject(new Error(STOPPED_BEFORE_CLAIM));
  }

  const waiter = Promise.withResolvers<string>();

  state.waiting.push(waiter);

  return waiter.promise;
}
