import type { ThreadToolUse } from '@heynixie/agent';
import type { WiredRead } from '@heynixie/kernel';
import type { MomentOptions, Stretch } from '../types.ts';

// The most tool uses that one read returns.
const BATCH = 200;

// The tool uses that began inside the stretch, oldest first. A read also returns those that began
// before it and were still running, which it leaves out.
export async function readStretchCalls(
  wired: WiredRead,
  options: Pick<MomentOptions, 'readToolUses'>,
  stretch: Stretch,
): Promise<readonly ThreadToolUse[]> {
  const calls: ThreadToolUse[] = [];
  let fromSeq = stretch.firstSeq;

  while (fromSeq <= stretch.lastSeq) {
    const read = await options.readToolUses(wired, {
      threadID: stretch.threadID,
      limit: BATCH,
      fromSeq,
      toSeq: stretch.lastSeq,
    });

    const placeSeq = fromSeq;
    const started = read.calls.filter((call) => call.seq >= placeSeq);

    calls.push(...started);

    const last = started.at(-1);

    if (last === undefined || read.calls.length < BATCH) {
      break;
    }

    fromSeq = last.seq + 1;
  }

  return calls;
}
