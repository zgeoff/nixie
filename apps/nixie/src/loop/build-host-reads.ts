import type { ShortIDs, SubjectRef, WiredRead } from '@heynixie/kernel';

interface ReadingHost {
  readonly readPorts: <T>(work: (wired: WiredRead) => Promise<T>) => Promise<T>;
  readonly shortIDs: Pick<ShortIDs, 'readShortID' | 'resolve'>;
}

export interface HostReads {
  // Reads through the host, and waits for it when it hasn't started yet.
  readonly read: <T>(work: (wired: WiredRead) => Promise<T>) => Promise<T>;

  // The short ID that the assistant reads for a thing, or null.
  readonly readShortID: (wired: WiredRead, subject: SubjectRef) => Promise<string | null>;

  // What an ID that the assistant reads names, or null for nothing that is still there.
  readonly resolveShortID: (wired: WiredRead, shortID: string) => Promise<SubjectRef | null>;
  readonly bind: (host: ReadingHost) => void;
}

// The read ports of the host that starts later, for a part that is built before it. Work that goes on
// from before a restart can ask in the moment between the host's start and the binding.
export function buildHostReads(): HostReads {
  const bound = Promise.withResolvers<ReadingHost>();

  return {
    read: async (work) => {
      const host = await bound.promise;

      return host.readPorts(work);
    },
    readShortID: async (wired, subject) => {
      const host = await bound.promise;

      return host.shortIDs.readShortID(subject, wired);
    },
    resolveShortID: async (wired, shortID) => {
      const host = await bound.promise;

      return host.shortIDs.resolve(shortID, wired);
    },
    bind: bound.resolve,
  };
}
