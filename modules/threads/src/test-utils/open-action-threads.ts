import { createKernelPorts } from '@heynixie/kernel';
import type { KernelPorts } from '@heynixie/kernel';
import { findAskingThread } from '../find-asking-thread.ts';
import type { ReadActionThread } from '../types.ts';

// The read of an action's thread for a test host: pass it the ports, and hand the read to a feature
// that sends news back. It names the thread in the action's cause, as a distribution with no calls
// does.
export function openActionThreads(): {
  readonly ports: KernelPorts;
  readonly readActionThread: ReadActionThread;
} {
  const ports = createKernelPorts();

  return {
    ports,
    readActionThread: async (wired, actionID) => {
      const work = await ports.readActionWork(wired, actionID);

      return findAskingThread(work?.cause ?? []);
    },
  };
}
