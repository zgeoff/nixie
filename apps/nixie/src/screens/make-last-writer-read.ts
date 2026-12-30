import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { createConversation } from '@heynixie/conversation';
import { SESSION_SUBJECT_TYPE } from '@heynixie/devices';
import type { ActionID, WiredRead, createKernelPorts } from '@heynixie/kernel';
import type { ThreadsService } from '@heynixie/threads';
import { toTagged } from '@zgeoff/std';

interface LastWriterPorts {
  readonly readRecord: ThreadsService['readRecord'];
  readonly readLastUserPost: ReturnType<typeof createConversation>['readLastUserPost'];
  readonly readActionWork: ReturnType<typeof createKernelPorts>['readActionWork'];
}

// Makes the read of the session that sent your newest message in any thread, which is null when you
// wrote none or no browser sent it. What you say on a call stands in the inbox alone.
export function makeLastWriterRead(
  ports: LastWriterPorts,
): (wired: WiredRead) => Promise<string | null> {
  return async (wired) => {
    const [post, [said]] = await Promise.all([
      ports.readLastUserPost(wired),
      ports.readRecord(wired, CONVERSATION_THREAD_ID, {
        isNewest: true,
        isFromUser: true,
        limit: 1,
      }),
    ]);

    const saidActionID = said?.from.kind === 'user' ? said.from.actionID : null;
    const actionID = post === null || (said?.seq ?? 0) > post.seq ? saidActionID : post.actionID;

    if (actionID === null) {
      return null;
    }

    const work = await ports.readActionWork(wired, toTagged<ActionID>(actionID));

    return work?.cause.find((subject) => subject.type === SESSION_SUBJECT_TYPE)?.id ?? null;
  };
}
