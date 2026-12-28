import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { TasksScope } from '../../types.ts';
import type { TaskParts } from '../types.ts';

// The operations and triggers that the thread an action works for was not given, such as a check that
// was started with a few tools. Empty for the user, whom no thread stands for.
export async function readWithheld(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'work'>,
  cause: ActionOrigin['cause'],
): Promise<readonly string[]> {
  const threadID = findAskingThread(cause);
  const allowed = threadID === null ? null : await parts.work.readAllowed(tx.wired, threadID);

  return allowed?.withheld ?? [];
}
