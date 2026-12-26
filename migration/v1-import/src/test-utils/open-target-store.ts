import { openSqliteStore } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import type { OpenedTargetStore } from '../run/types.ts';

// Opens the new target file as the real store, as the distribution's target does, and throws any
// commit hook error so a test sees it.
export async function openTargetStore(path: string): Promise<OpenedTargetStore> {
  const opened = await openSqliteStore(path, {
    log: throwHookFailure,
  });

  return opened.kind === 'opened' ? opened : { kind: 'refused', detail: opened.kind };
}
