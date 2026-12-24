import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { SESSION_SUBJECT_TYPE } from '@heynixie/devices';
import type { ActionID, WiredRead, createKernelPorts } from '@heynixie/kernel';
import type { ThreadsService } from '@heynixie/threads';
import { toTagged } from '@zgeoff/std';

interface LastWriterPorts {
  readonly readRecord: ThreadsService['readRecord'];
  readonly readActionWork: ReturnType<typeof createKernelPorts>['readActionWork'];
}

// Makes the read of the session that sent your newest message, which is null when you wrote none or no
// browser sent it.
export function makeLastWriterRead(
  ports: LastWriterPorts,
): (wired: WiredRead) => Promise<string | null> {
  return async (wired) => {
    const messages = await ports.readRecord(wired, CONVERSATION_THREAD_ID, {
      isNewest: true,
      isFromUser: true,
      limit: 1,
    });

    const from = messages.at(-1)?.from;

    if (from?.kind !== 'user') {
      return null;
    }

    const work = await ports.readActionWork(wired, toTagged<ActionID>(from.actionID));

    return work?.cause.find((subject) => subject.type === SESSION_SUBJECT_TYPE)?.id ?? null;
  };
}
