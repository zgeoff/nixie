import type { createOutsideStorage } from '@heynixie/files/test-utils';
import type { WiredRead } from '@heynixie/kernel';
import { createModels, createRequestCopies } from '@heynixie/models';
import invariant from 'tiny-invariant';

type ReadPorts = <T>(work: (wired: WiredRead) => Promise<T>) => Promise<T>;

// The models feature with no provider, which keeps a copy of each request while the user has copies on.
// The copies outlive a restart of the host, so build the feature again on the same storage.
export function buildCopiedModels(outside: ReturnType<typeof createOutsideStorage>) {
  const models = createModels({
    providers: [],
    copies: createRequestCopies({
      storage: outside.storage,
      days: 7,
      bytes: 10_000_000,
      scrubText: (text) => text,
    }),
  });

  const copies = models.copies;

  invariant(copies !== null, 'the models keep copies');

  return {
    feature: models.feature,
    keepCopy: copies.keepCopy,

    // The body of each copy still in the storage, the oldest named "copy 1". Throws on one that doesn't
    // open.
    readBodies: async (read: ReadPorts): Promise<ReadonlyMap<string, string>> => {
      const bodies = new Map<string, string>();

      for (const requestID of outside.held.keys()) {
        const copy = await copies.readCopyBody(requestID, { read });

        invariant(copy.kind === 'read', `the copy of ${requestID} stayed and does not open`);

        bodies.set(`copy ${String(bodies.size + 1)}`, new TextDecoder().decode(copy.bytes));
      }

      return bodies;
    },
  };
}
