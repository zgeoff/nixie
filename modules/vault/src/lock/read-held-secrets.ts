import { parseOrigins } from '../entry/parse-origins';
import { collectGuardedSecrets } from '../guard/collect-guarded-secrets';
import type { SecretHolder } from '../guard/make-secret-holder-reader';
import { readEntryByID } from '../store/read-entry-by-id';
import type { VaultContext } from '../types';
import type { OpenKeys } from './create-open-keys';
import { readLockedSecret } from './read-locked-secret';

// The locked secrets that a running attempt holds open now, never a key that still waits for its
// attempt, so the guard dots them out of a result and refuses a URL that carries one. Nothing keeps
// the opened text once the guard is done with it.
export async function readHeldSecrets(
  context: VaultContext,
  openKeys: OpenKeys,
): Promise<readonly SecretHolder[]> {
  const holders: SecretHolder[] = [];

  for (const tap of openKeys.listOpen()) {
    const row = await readEntryByID(context.log.writer.db, tap.entryID);

    if (row === undefined || row.state === 'forgotten' || row.is_locked === 0) {
      continue;
    }

    const secret = await readLockedSecret(
      context,
      { entryID: row.entry_id, secretKeyID: row.secret_key_id },
      tap.key,
    );

    if (secret !== null) {
      const origins = parseOrigins(row.origins);

      holders.push(
        ...collectGuardedSecrets(row.kind, secret).map((guarded) => ({
          secret: guarded.secret,
          isCardCode: guarded.isCardCode,
          origins,
        })),
      );
    }
  }

  return holders;
}
