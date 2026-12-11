import type { Log } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { conversationTaskID } from '@heynixie/tasks/task';

export type LogThreadOutcome =
  | { readonly status: 'ok'; readonly thread: string }
  | { readonly status: 'error'; readonly message: string };

const unknownThreadMessage =
  'no task has that short ID: pass the ID that task.list shows, or conversation for the ' +
  "conversation's thread, or leave thread out to read your own";

interface LogThreadRequest {
  readonly requested: string | undefined;
  readonly ownThread: string;
}

// The thread a read covers: the caller's own when it names none, the conversation's when it names
// conversation, and otherwise the task whose short ID it names. A name with no task.created record
// on its thread names no task, however many other records the thread holds.
export async function resolveLogThread(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  request: LogThreadRequest,
): Promise<LogThreadOutcome> {
  const requested = request.requested;

  if (requested === undefined) {
    return { status: 'ok', thread: request.ownThread };
  }

  if (requested === conversationTaskID || requested === request.ownThread) {
    return { status: 'ok', thread: requested };
  }

  const [first] = await readRecords(log, {
    afterSequence: 0,
    thread: requested,
    kinds: ['task.created'],
    limit: 1,
  });

  return first === undefined
    ? { status: 'error', message: unknownThreadMessage }
    : { status: 'ok', thread: requested };
}
