import { ActionFailureError } from '../../../system/act/action-failure-error.ts';
import type { Origin, ReadAct, SourceThread } from '../../../system/modules/types.ts';
import { formatThreadSubject } from './format-thread-subject.ts';
import { toThreadPath } from './to-thread-path.ts';

// The page of a thread that a message tells of, beside the message's own words. nixie refuses the
// read of a thread that the conversation doesn't hold, which answers none.
export async function describeConversationThread(
  thread: SourceThread,
  read: ReadAct,
): Promise<Origin | null> {
  let history;

  try {
    history = await read('conversation.history', { threadID: thread.threadID, newest: true });
  } catch (error) {
    if (error instanceof ActionFailureError) {
      return null;
    }

    throw error;
  }

  if (!('items' in history) || history.isMain === true) {
    return null;
  }

  return {
    label: formatThreadSubject(history.subject),
    to: toThreadPath(thread.threadID),
    isBeside: true,
  };
}
