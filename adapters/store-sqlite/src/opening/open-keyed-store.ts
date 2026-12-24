import { openSqliteStore } from '../open-sqlite-store.ts';
import type { SqliteStoreOptions } from '../open-sqlite-store.ts';
import type { OpenedKeyRing } from './open-root-key-ring.ts';
import type { OpenedKeyedStore } from './types.ts';

// Opens the store beside the key ring that reads it, and gives each way it can't open as one refusal
// to print.
export async function openKeyedStore(
  dataPath: string,
  key: Extract<OpenedKeyRing, { kind: 'opened' }>,
  options: Pick<SqliteStoreOptions, 'log'>,
): Promise<OpenedKeyedStore> {
  const opened = await openSqliteStore(dataPath, { log: options.log });

  if (opened.kind !== 'opened') {
    return {
      kind: 'refused',
      reason: `store-${opened.kind}`,
      detail: opened.kind === 'unreadable' ? opened.reason : opened.path,
    };
  }

  return {
    kind: 'opened',
    store: opened.store,
    keyRing: key.keyRing,
    rootKeyTexts: key.rootKeyTexts,
  };
}
