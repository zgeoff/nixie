import type { SealedColumn, VaultContext } from '../types';
import { writeKeyReservation } from './write-key-reservation';
import { writeKeyRow } from './write-key-row';

// Saves a value in the key store under a random key ID, wrapped by the deployment key, so the
// database holds no copy of it and a delete of the row destroys it. The key is marked first, so a
// stop before a committed entry names it leaves a mark for the next start to find.
export async function writeSealedValue(
  context: VaultContext,
  column: SealedColumn,
  value: string,
): Promise<string> {
  const keyID = await writeKeyReservation(context);

  await writeKeyRow(context, { keyID, column, value });

  return keyID;
}
