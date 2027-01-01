import { match } from 'ts-pattern';
import { openSqliteStore } from '../open-sqlite-store.ts';
import type { SqliteStoreOptions } from '../open-sqlite-store.ts';
import type { OpenedKeyRing } from './open-root-key-ring.ts';
import type { OpenedKeyedStore } from './types.ts';

// Opens the store beside the key ring that reads it, and gives each way it can't open as one refusal
// to print.
export async function openKeyedStore(
  dataPath: string,
  key: Extract<OpenedKeyRing, { kind: 'opened' }>,
  options: Pick<SqliteStoreOptions, 'log' | 'installation'>,
): Promise<OpenedKeyedStore> {
  const opened = await openSqliteStore(dataPath, options);

  if (opened.kind === 'refused') {
    return opened;
  }

  if (opened.kind !== 'opened') {
    const detail = match(opened)
      .with(
        { kind: 'locked' },
        (locked) =>
          `${locked.path} is locked by another nixie, by a backup or a restore, or by another program, such as a database tool; try again once it has ended`,
      )
      .with({ kind: 'hard-linked' }, (linked) => linked.path)
      .with({ kind: 'unreadable' }, (unreadable) => unreadable.reason)
      .exhaustive();

    return { kind: 'refused', reason: `store-${opened.kind}`, detail };
  }

  return {
    kind: 'opened',
    store: opened.store,
    keyRing: key.keyRing,
    rootKeyTexts: key.rootKeyTexts,
  };
}
