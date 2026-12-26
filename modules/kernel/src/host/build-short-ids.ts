import type { ReadTransaction } from '../core-tier/types.ts';
import type { ShortIDs, WiredRead } from '../types.ts';
import type { OpenedKernel } from './open-kernel.ts';

// The short IDs a model reads, each read in its own read transaction, or inside the caller's when
// it passes its handle. A forgotten subject's short ID finds nothing.
export function buildShortIDs(opened: OpenedKernel): ShortIDs {
  const log = opened.context.log;

  const readIn = <T>(
    wired: WiredRead | undefined,
    read: (tx: ReadTransaction) => Promise<T>,
  ): Promise<T> =>
    wired === undefined
      ? opened.context.read((ktx) => read(ktx.tx))
      : read(opened.env.wired.readRead(wired));

  return {
    readShortID: (subject, wired) => readIn(wired, (tx) => log.readShortID(tx, subject)),
    resolve: (shortID, wired) =>
      readIn(wired, async (tx) => {
        const subject = await log.resolveShortID(tx, shortID);

        if (subject === null) {
          return null;
        }

        const erased = await log.readIsErased(tx, subject);

        return erased ? null : subject;
      }),
  };
}
