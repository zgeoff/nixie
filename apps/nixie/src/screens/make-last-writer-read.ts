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
// wrote none or no browser sent it. A message that `conversation.post` sent stands in the main
// conversation's first inbox alone.
export function makeLastWriterRead(
  ports: LastWriterPorts,
): (wired: WiredRead) => Promise<string | null> {
  return async (wired) => {
    const [post, [delivered]] = await Promise.all([
      ports.readLastUserPost(wired),
      ports.readRecord(wired, CONVERSATION_THREAD_ID, {
        isNewest: true,
        isFromUser: true,
        limit: 1,
      }),
    ]);

    const deliveredActionID = delivered?.from.kind === 'user' ? delivered.from.actionID : null;

    const actionID =
      post === null || (delivered?.seq ?? 0) > post.seq ? deliveredActionID : post.actionID;

    if (actionID === null) {
      return null;
    }

    const work = await ports.readActionWork(wired, toTagged<ActionID>(actionID));

    return work?.cause.find((subject) => subject.type === SESSION_SUBJECT_TYPE)?.id ?? null;
  };
}
