import { match } from 'ts-pattern';
import { DatabaseError } from '../sqlite/database-error.ts';
import { isDamageError } from '../sqlite/is-damage-error.ts';
import { isLockError } from '../sqlite/is-lock-error.ts';
import { buildLiveRefusal } from './build-live-refusal.ts';
import type { RefusedRestore, RestoreWork } from './types.ts';

export type LiveStore =
  | { readonly kind: 'replaceable' }

  // SQLite can't open it, and what it still holds may matter to the user.
  | { readonly kind: 'damaged'; readonly reason: string }
  | RefusedRestore;

// Whether the restore may put another store in place of this one. The open and close also clear the
// log that a killed nixie leaves.
export async function checkLiveStore(work: RestoreWork): Promise<LiveStore> {
  const request = work.request;
  const destination = work.destination;

  if (destination === null || !destination.probeUnchanged(work.lock.realPath)) {
    return {
      kind: 'refused',
      reason: 'store-changed',
      detail: 'The destination changed after inspection. Stop other writers and try again',
    };
  }

  if (destination.damage !== null) {
    return { kind: 'damaged', reason: destination.damage };
  }

  const opened = await work.steps.openStore(request.dataPath, {
    writerLock: work.lock,
    log: request.log,
  });

  if (opened.kind !== 'opened') {
    return match(opened)
      .returnType<LiveStore>()
      .with({ kind: 'refused' }, (refusal) => refusal)
      .with({ kind: 'locked' }, buildLiveRefusal)
      .with({ kind: 'hard-linked' }, () => ({
        kind: 'refused',
        reason: 'store-hard-linked',
        detail: `${request.dataPath} has a second hard link`,
      }))
      .with({ kind: 'unreadable', isDamaged: true }, (damaged) => ({
        kind: 'damaged',
        reason: damaged.reason,
      }))
      .with({ kind: 'unreadable' }, buildLiveRefusal)
      .exhaustive();
  }

  try {
    // Another program may lock only the writes, which still lets the store open.
    await opened.store.withWriteTransaction(() => Promise.resolve());

    return { kind: 'replaceable' };
  } catch (error) {
    if (isLockError(error)) {
      return buildLiveRefusal({ kind: 'locked', path: request.dataPath });
    }

    if (error instanceof DatabaseError && isDamageError(error)) {
      return { kind: 'damaged', reason: error.message };
    }

    throw error;
  } finally {
    await opened.store.close();
  }
}
