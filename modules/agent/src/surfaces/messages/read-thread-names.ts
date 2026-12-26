import type { WiredRead } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';
import type { SurfaceParts, ThreadNames } from '../types.ts';

// What to call a thread: the distribution's name for it, or its short ID when it has none.
export async function readThreadNames(
  parts: SurfaceParts,
  wired: WiredRead,
  threadID: string,
): Promise<ThreadNames> {
  const named = await parts.options.readThreadNames?.(wired, threadID);

  if (named !== undefined && named !== null) {
    return named;
  }

  const subject = { type: THREAD_SUBJECT_TYPE, id: threadID };

  const shortID = await parts.host.shortIDs.readShortID(subject, wired);

  return { other: shortID ?? threadID };
}
