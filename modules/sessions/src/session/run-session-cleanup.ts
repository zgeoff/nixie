import { removeSummaryKeys } from '@heynixie/compaction';
import { removeWebFetchThread } from '@heynixie/connectors/web';
import { writeRecords } from '@heynixie/log/records';
import { modelSessionCleanupCompletedCodec } from '@heynixie/models';
import { conversationTaskID, readRunningStep, waitForStepEnd } from '@heynixie/tasks/task';
import type { ConversationRun, SessionCleanupCause } from '../types';
import { runGuestPurge } from '../utils/run-guest-purge';
import { writeSessionInvalidated } from './write-session-invalidated';

// A null sandbox is a runner that holds no key yet, so no guest holds a session to purge.
type CleanupRun = Pick<
  ConversationRun,
  'context' | 'harness' | 'command' | 'session' | 'clearFetchPauses'
> & { readonly sandbox: ConversationRun['sandbox'] | null };

export function runSessionCleanup(run: CleanupRun, cause: SessionCleanupCause): Promise<void> {
  return run.session.withInvalidation(async (lastStep, stopping) => {
    if (lastStep !== undefined) {
      await waitForStepEnd({
        context: run.context,
        readStep: () => readRunningStep(run.context, conversationTaskID),
        step: lastStep,
        stopping,
      });
    }

    run.clearFetchPauses();

    await writeSessionInvalidated(run.context, cause);
    await removeSummaryKeys(run.context.log, conversationTaskID);
    await removeWebFetchThread(run.context.log, conversationTaskID);

    if (run.sandbox !== null) {
      await runGuestPurge({ harness: run.harness, sandbox: run.sandbox, command: run.command });
    }

    await writeRecords(run.context.log, [
      {
        kind: modelSessionCleanupCompletedCodec.kind,
        definitions: run.context.definitions(),
        thread: conversationTaskID,
        payload: modelSessionCleanupCompletedCodec.encode(cause),
      },
    ]);
  });
}
