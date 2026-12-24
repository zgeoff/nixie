import type { SubjectRef } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { ScriptsTables } from '../types.ts';

// Whether the caller may read the script and stop it: the user may, and the thread that started it.
export function isOwnScript(
  row: Pick<ScriptsTables['scripts_scripts'], 'starter_id'>,
  cause: readonly SubjectRef[],
): boolean {
  const caller = findAskingThread(cause);

  return caller === null || caller === row.starter_id;
}
