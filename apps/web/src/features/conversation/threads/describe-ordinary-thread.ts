import { readRefusalKind } from '../../../system/act/read-refusal-kind.ts';
import type { Origin, ReadAct } from '../../../system/modules/types.ts';
import { buildThreadPath } from './build-thread-path.ts';

export async function describeOrdinaryThread(
  threadID: string,
  read: ReadAct,
  inboxID?: string,
): Promise<Origin | null> {
  try {
    const page = await read('conversation.read-thread', { threadID });

    const thread = page.thread;

    // Asked for an inbox, the thread of its ID counts only when that inbox takes part in it.
    if (
      inboxID !== undefined &&
      !thread.participants.some((participant) => participant.inboxID === inboxID)
    ) {
      return null;
    }

    return { label: thread.subject, to: buildThreadPath(thread.threadID) };
  } catch (error) {
    if (readRefusalKind(error) === 'unknown-thread') {
      return null;
    }

    throw error;
  }
}
