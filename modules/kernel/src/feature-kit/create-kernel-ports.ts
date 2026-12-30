import type { KernelPorts, KernelReads } from '../types.ts';
import { portsKey } from './ports-key.ts';

// Reads of the kernel for the parts a distribution makes before its host runs. They read through the
// host that took them in its plan, and throw while no host holds them.
export function createKernelPorts(): KernelPorts {
  let bound: KernelReads | null = null;

  const getBound = (name: keyof KernelReads): KernelReads => {
    if (bound === null) {
      throw new Error(`${name} was called while no running host holds these kernel ports`);
    }

    return bound;
  };

  return {
    readWaitingQuestions: (wired, withdrawnBy) =>
      getBound('readWaitingQuestions').readWaitingQuestions(wired, withdrawnBy),
    readAskedAction: (wired, from) => getBound('readAskedAction').readAskedAction(wired, from),
    readActionWork: (wired, actionID) => getBound('readActionWork').readActionWork(wired, actionID),
    readStatus: () => getBound('readStatus').readStatus(),
    [portsKey]: {
      bind: (reads) => {
        if (bound !== null) {
          throw new Error('these kernel ports belong to a host that still runs');
        }

        bound = reads;

        return () => {
          bound = null;
        };
      },
    },
  };
}
