import type { SubjectRef } from '@heynixie/kernel';
import type { ScriptsTables } from '../types.ts';
import { findCallingThread } from './find-calling-thread.ts';

// Whether the caller may read the script and stop it: the user may, and the thread that started it.
export function isOwnScript(
  row: Pick<ScriptsTables['scripts_scripts'], 'starter_id'>,
  cause: readonly SubjectRef[],
): boolean {
  const caller = findCallingThread(cause);

  return caller === null || caller === row.starter_id;
}
