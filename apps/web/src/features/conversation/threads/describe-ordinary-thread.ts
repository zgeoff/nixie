import { readRefusalKind } from '../../../system/act/read-refusal-kind.ts';
import type { Origin, ReadAct } from '../../../system/modules/types.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import { buildThreadPath } from './build-thread-path.ts';

export async function describeOrdinaryThread(
  threadID: string,
  read: ReadAct,
): Promise<Origin | null> {
  if (threadID === CONVERSATION_THREAD_ID) {
    return { label: 'Conversation', to: '/' };
  }

  try {
    const page = await read('conversation.read-thread', { threadID });

    const thread = page.thread;

    return { label: thread.subject, to: buildThreadPath(thread.threadID) };
  } catch (error) {
    if (readRefusalKind(error) === 'unknown-thread') {
      return null;
    }

    throw error;
  }
}
