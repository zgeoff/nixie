import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';
import type { TasksScope } from '../../types.ts';
import type { TaskParts } from '../types.ts';

// The operations and triggers that a thread an action works for was not given, such as a check that
// was started with a few tools and may since have ended. A script and the work that started it are
// each a thread, and each counts. Empty for the user, who has none.
export async function readWithheld(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'work'>,
  cause: ActionOrigin['cause'],
): Promise<readonly string[]> {
  const threadIDs = cause
    .filter((subject) => subject.type === THREAD_SUBJECT_TYPE)
    .map((subject) => subject.id);

  const withheld = new Set<string>();

  for (const threadID of threadIDs) {
    const allowed = await parts.work.readAllowed(tx.wired, threadID);

    for (const name of allowed?.withheld ?? []) {
      withheld.add(name);
    }
  }

  return [...withheld];
}
