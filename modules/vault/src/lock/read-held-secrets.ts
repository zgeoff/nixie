import { parseOrigins } from '../entry/parse-origins';
import type { SecretHolder } from '../guard/make-secret-holder-reader';
import { readEntryByID } from '../store/read-entry-by-id';
import type { VaultContext } from '../types';
import type { HeldTaps } from './create-held-taps';
import { readLockedSecret } from './read-locked-secret';

// The locked secrets that an attempt holds open now, so the guard dots them out of a result and
// refuses a URL that carries one. Nothing keeps the opened text once the guard is done with it.
export async function readHeldSecrets(
  context: VaultContext,
  heldTaps: HeldTaps,
): Promise<readonly SecretHolder[]> {
  const holders: SecretHolder[] = [];

  for (const tap of heldTaps.listHeld()) {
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
      holders.push({ secret, origins: parseOrigins(row.origins) });
    }
  }

  return holders;
}
