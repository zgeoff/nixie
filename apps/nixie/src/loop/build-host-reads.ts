import type { Clock, ShortIDs, SubjectRef, WiredRead } from '@heynixie/kernel';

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

// Leave time for the other context readers queued behind this transaction.
const CONTEXT_READ_MS = 1000;

// The read ports of the host that starts later, for a part that is built before it. Work that goes on
// from before a restart can ask in the moment between the host's start and the binding.
export function buildHostReads(clock: Clock): HostReads {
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

        const done = new AbortController();

        const waitForLimit = async (): Promise<never> => {
          await clock.sleep(CONTEXT_READ_MS, AbortSignal.any([signal, done.signal]));

          throw new Error('the context read ended before it finished');
        };

        try {
          return await Promise.race([work(wired), waitForLimit()]);
        } finally {
          done.abort();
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
