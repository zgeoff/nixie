import { writeRecords } from '@heynixie/log/records';
import { modelSessionCleanupCompletedCodec } from '@heynixie/models';
import { conversationTaskID, readRunningStep, waitForStepEnd } from '@heynixie/tasks/task';
import type { ConversationRun, SessionCleanupCause } from '../types';
import { removeSessionCopies } from '../utils/remove-session-copies';
import { runGuestPurge } from '../utils/run-guest-purge';
import { writeSessionInvalidated } from './write-session-invalidated';

// A null sandbox is a runner that holds no key yet, so no guest holds a session to purge.
type CleanupRun = Pick<
  ConversationRun,
  'context' | 'harness' | 'command' | 'session' | 'clearFetchPauses'
> & {
  readonly sandbox: ConversationRun['sandbox'] | null;

  // marks each listed sandbox of the conversation as never used again and removes it in the
  // background
  readonly retireSandboxes: () => Promise<void>;
};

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
    await removeSessionCopies(run.context.log, conversationTaskID);

    // A loop guest keeps no session state, but one that outside text took over can leave files in
    // its sandbox, and an older sandbox whose removal failed still lists, so each sandbox retires
    // with no wait for its removal.
    if (run.harness.roles !== null) {
      await run.retireSandboxes();
    } else if (run.sandbox !== null) {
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
