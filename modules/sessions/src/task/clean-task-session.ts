import { writeRecords } from '@heynixie/log/records';
import { modelSessionCleanupCompletedCodec, modelSessionInvalidatedCodec } from '@heynixie/models';
import type { Sandbox } from '@heynixie/sandbox';
import type { SessionCleanupCause } from '../types';
import { removeSessionCopies } from '../utils/remove-session-copies';
import { isGuestPurged } from './pick-cleaned-task-ids';
import type { SandboxRunnerOptions } from './sandbox-runner-options';

export interface TaskSessionCleanup {
  readonly taskID: string;
  readonly cause: SessionCleanupCause;

  // purges the guest's session state, or retires the listed sandboxes of a guest that keeps none
  readonly cleanSandboxes: (sandboxes: readonly Sandbox[]) => Promise<void>;
}

// The invalidation goes in even before the task's first session opens, because the step whose turn
// ended before the forget commits that session only now.
export async function cleanTaskSession(
  options: Pick<SandboxRunnerOptions, 'context' | 'sandboxes'>,
  cleanup: TaskSessionCleanup,
): Promise<void> {
  const context = options.context;

  await writeRecords(context.log, [
    {
      kind: modelSessionInvalidatedCodec.kind,
      definitions: context.definitions(),
      thread: cleanup.taskID,
      payload: modelSessionInvalidatedCodec.encode(cleanup.cause),
    },
  ]);

  await removeSessionCopies(context.log, cleanup.taskID);

  const sandboxes = await options.sandboxes.list(cleanup.taskID);

  if (isGuestPurged(sandboxes.length)) {
    await cleanup.cleanSandboxes(sandboxes);
  }

  await writeRecords(context.log, [
    {
      kind: modelSessionCleanupCompletedCodec.kind,
      definitions: context.definitions(),
      thread: cleanup.taskID,
      payload: modelSessionCleanupCompletedCodec.encode(cleanup.cause),
    },
  ]);
}
