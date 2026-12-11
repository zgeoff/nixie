import type { APIContext } from '@heynixie/api';
import type { CodeSandboxLister } from '@heynixie/connectors/code';
import { removeWebFetchThread } from '@heynixie/connectors/web';
import type { Erasable } from '@heynixie/log/erasure';
import type { LogTables } from '@heynixie/log/records';
import { writeRecords } from '@heynixie/log/records';
import type { LogIndexErasure } from '@heynixie/memory';
import { modelSessionInvalidatedCodec } from '@heynixie/models';
import type { StaleSandboxesOptions } from '@heynixie/sandbox';
import { conversationTaskID } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import { startConversationErasure } from './start-conversation-erasure';
import { writeConversationReset } from './write-conversation-reset';

export interface ConversationErasureRequest {
  readonly mode: 'conversations';
}

interface RecordCleanupCause {
  readonly recordSequence: number;
}

export interface ConversationErasableOptions {
  readonly context: APIContext;
  readonly adapter: StaleSandboxesOptions['adapter'] & CodeSandboxLister;

  // closes the API and stops every task, so nothing writes to the conversation
  readonly stopWork: () => Promise<void>;

  // cleans each task's session as a forget of the record does, then starts no task turn until the
  // stop, so no task holds what it read of the conversation
  readonly cleanupTaskSessions: (cause: RecordCleanupCause) => Promise<void>;

  // the log index, which a reset empties of the conversation's messages
  readonly logIndex: LogIndexErasure;

  // empties the web fetch pause of every host, because a host name can show what a conversation read
  readonly clearFetchPauses: () => void;
}

// The conversation's runner methods. A reset captures every key of the conversation's thread and
// its code sandboxes, and has no child. Before the start it stops the work on the thread, destroys
// the guest's sandboxes and ends the session, and it writes log_reset beside erasure.finished.
export function buildConversationErasable(
  options: ConversationErasableOptions,
): Erasable<ConversationErasureRequest> {
  const context = options.context;

  return {
    before: async () => {
      // Any task can read the conversation, so the runners clean every task's session from the
      // thread's last record while they still run, and the stop comes after.
      const lastSequence = await readLastThreadSequence(context, conversationTaskID);

      if (lastSequence !== null) {
        await options.cleanupTaskSessions({ recordSequence: lastSequence });
      }

      await options.stopWork();

      options.clearFetchPauses();

      // The agent CLI keeps the conversation's transcript on its sandbox's disk, so a kept sandbox
      // would resume it.
      const sandboxes = await options.adapter.list(conversationTaskID);

      await Promise.all(sandboxes.map((sandbox) => sandbox.destroy()));

      const [invalidated] = await writeRecords(context.log, [
        {
          kind: modelSessionInvalidatedCodec.kind,
          definitions: context.definitions(),
          thread: conversationTaskID,
          payload: modelSessionInvalidatedCodec.encode({}),
        },
      ]);

      invariant(invalidated, 'the log wrote no model.session_invalidated record');
    },
    start: (tx) => startConversationErasure(tx, context),
    hide: () => options.logIndex.removeThread(conversationTaskID),
    readChildren: () => Promise.resolve([]),
    toRequest: () => ({ mode: 'conversations' }),
    writeFinished: (tx, finished) => writeConversationReset(tx, context, finished),
    cleanIndexes: async () => {
      options.clearFetchPauses();

      await options.logIndex.removeThread(conversationTaskID);
      await options.logIndex.removeShredded();

      await removeWebFetchThread(context.log, conversationTaskID);
    },
  };
}

// The sequence of the last record on the thread, or null when the thread holds none.
async function readLastThreadSequence(context: APIContext, thread: string): Promise<number | null> {
  const row = await context.log.writer.db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select((eb) => eb.fn.max('sequence').as('last'))
    .where('thread', '=', thread)
    .executeTakeFirst();

  return row?.last ?? null;
}
