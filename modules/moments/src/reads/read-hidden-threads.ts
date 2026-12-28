import type { WiredRead } from '@heynixie/kernel';
import type { MomentOptions, MomentReader } from '../types.ts';

// The threads among these whose moments the reader may not reach. None without the port.
export async function readHiddenThreads(
  wired: WiredRead,
  options: Pick<MomentOptions, 'canReadMoments'>,
  reader: MomentReader,
  threadIDs: readonly string[],
): Promise<readonly string[]> {
  const canReadMoments = options.canReadMoments;

  if (canReadMoments === undefined) {
    return [];
  }

  const hidden: string[] = [];

  for (const threadID of new Set(threadIDs)) {
    const isReadable = await canReadMoments(wired, reader, threadID);

    if (!isReadable) {
      hidden.push(threadID);
    }
  }

  return hidden;
}
