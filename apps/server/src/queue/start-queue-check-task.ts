import { writeInboxRecords } from '@heynixie/tasks/inbox';
import type { RunStep } from '@heynixie/tasks/task';
import { createSystemTask } from '@heynixie/tasks/task';
import { buildToolTextValues } from '@heynixie/tools/registry';
import type { ServerParts } from '../types';
import { runWithRetry } from '../utils/run-with-retry';
import { makeQueueCheckStep } from './make-queue-check-step';
import { queueCheckTaskID } from './queue-check-task-id';

export async function startQueueCheckTask(parts: ServerParts): Promise<RunStep> {
  await runWithRetry(() => createQueueCheckWake(parts), {
    signal: parts.cleanup.signal,
    log: parts.log,
    clock: parts.context.clock,
    step: 'queue_check',
  });

  return makeQueueCheckStep({
    context: parts.context,
    queue: parts.tools.actions.queue,
    makeDecide: parts.decisions,
    tool: parts.tools.actions.logConnector.tool,
    textValues: buildToolTextValues(parts.config.owner.name),
  });
}

async function createQueueCheckWake(parts: ServerParts): Promise<void> {
  await createSystemTask(parts.context, queueCheckTaskID);

  await writeInboxRecords(parts.context, [
    {
      kind: 'task.wake',
      definitions: parts.context.definitions(),
      thread: queueCheckTaskID,
      payload: { at: parts.context.clock.now() },
    },
  ]);
}
