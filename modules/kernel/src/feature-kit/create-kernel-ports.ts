import type { KernelBindings, KernelPorts } from '../types.ts';
import { portsKey } from './ports-key.ts';

// Give each feature only the functions it needs. The host binds them at start and releases them at stop.
export function createKernelPorts(): KernelPorts {
  let bound: KernelBindings | null = null;

  const getBound = (name: keyof KernelBindings): KernelBindings => {
    if (bound === null) {
      throw new Error(`${name} was called while no running host holds these kernel ports`);
    }

    return bound;
  };

  return {
    capability: (...args) => getBound('capability').capability(...args),
    createActor: (wired, label) => getBound('createActor').createActor(wired, label),
    retireActor: (wired, id) => getBound('retireActor').retireActor(wired, id),
    readWaitingQuestions: (wired, withdrawnBy, viewerID) =>
      getBound('readWaitingQuestions').readWaitingQuestions(wired, withdrawnBy, viewerID),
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
