import type { ShortIDs, SubjectRef, WiredRead } from '@heynixie/kernel';

interface ReadingHost {
  readonly readPorts: <T>(work: (wired: WiredRead) => Promise<T>) => Promise<T>;
  readonly shortIDs: Pick<ShortIDs, 'readShortID' | 'resolve'>;
}

export interface HostReads {
  // Reads through the host, and waits for it when it hasn't started yet.
  readonly read: <T>(work: (wired: WiredRead) => Promise<T>, signal?: AbortSignal) => Promise<T>;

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
    read: async (work, signal) => {
      const host = await bound.promise;

      if (signal === undefined) {
        return host.readPorts(work);
      }

      // End the transaction itself so a stalled reader releases the shared connection.
      return host.readPorts(async (wired) => {
        signal.throwIfAborted();

        const stopped = Promise.withResolvers<never>();

        const onAbort = () => {
          stopped.reject(new Error('the context read ended'));
        };

        signal.addEventListener('abort', onAbort, { once: true });

        try {
          return await Promise.race([work(wired), stopped.promise]);
        } finally {
          signal.removeEventListener('abort', onAbort);
        }
      });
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
