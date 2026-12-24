import type { WiredTx } from '@heynixie/kernel';
import type { Delivered, ThreadView } from '@heynixie/threads';
import invariant from 'tiny-invariant';

export interface TellPorts {
  readonly deliver: (wired: WiredTx, threadID: string) => Promise<Delivered>;
  readonly readThread: (wired: WiredTx, threadID: string) => Promise<ThreadView | null>;
}

// Tells the thread that started a script, or the nearest one above it that hasn't ended, such as the
// starter of a task that is done.
export async function writeTold(
  wired: WiredTx,
  ports: TellPorts,
  starterID: string,
): Promise<void> {
  let threadID: string | null = starterID;

  while (threadID !== null) {
    const delivered = await ports.deliver(wired, threadID);

    if (delivered.kind !== 'ended') {
      invariant(delivered.kind === 'accepted', `the message was refused: ${delivered.kind}`);

      return;
    }

    const thread: ThreadView | null = await ports.readThread(wired, threadID);

    threadID = thread?.startedBy ?? null;
  }
}
