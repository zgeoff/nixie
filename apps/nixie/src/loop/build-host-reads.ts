import type { WiredRead } from '@heynixie/kernel';

type ReadPorts = <T>(work: (wired: WiredRead) => Promise<T>) => Promise<T>;

export interface HostReads {
  // Reads through the host, and waits for it when it hasn't started yet.
  readonly read: <T>(work: (wired: WiredRead) => Promise<T>) => Promise<T>;
  readonly bind: (readPorts: ReadPorts) => void;
}

// The read ports of the host that starts later, for a part that is built before it. Work that goes on
// from before a restart can ask in the moment between the host's start and the binding.
export function buildHostReads(): HostReads {
  const bound = Promise.withResolvers<ReadPorts>();

  return {
    read: async (work) => {
      const readPorts = await bound.promise;

      return readPorts(work);
    },
    bind: bound.resolve,
  };
}
