import { parseOrigins } from '../entry/parse-origins';
import { collectGuardedSecrets } from '../guard/collect-guarded-secrets';
import type { SecretHolder } from '../guard/make-secret-holder-reader';
import { readEntryByID } from '../store/read-entry-by-id';
import type { VaultContext } from '../types';
import type { OpenKeys } from './create-open-keys';
import { readLockedSecret } from './read-locked-secret';

// The locked secrets of each running attempt that holds a key, for the guard to dot out and to
// refuse in a URL. A key opens the entry's secret here only before its deadline. From then on the
// guard has the texts that the attempt opened or sealed with the key, and nothing decrypts again.
export async function readHeldSecrets(
  context: VaultContext,
  openKeys: OpenKeys,
): Promise<readonly SecretHolder[]> {
  const holders: SecretHolder[] = [];

  for (const call of openKeys.listOpen()) {
    const row = await readEntryByID(context.log.writer.db, call.entryID);

    if (row === undefined || row.state === 'forgotten' || row.is_locked === 0) {
      continue;
    }

    const held = call.key;

    const current =
      held === null
        ? null
        : await readLockedSecret(
            context,
            { entryID: row.entry_id, secretKeyID: row.secret_key_id },
            () => (openKeys.listOpen().some((open) => open.key === held) ? held : null),
          );

    const texts = current === null ? call.secrets : [...call.secrets, current.secret];

    const secrets = new Set(texts);

    const origins = parseOrigins(row.origins);

    holders.push(
      ...[...secrets].flatMap((secret) =>
        collectGuardedSecrets(row.kind, secret).map((guarded) => ({
          secret: guarded.secret,
          isCardCode: guarded.isCardCode,
          origins,
        })),
      ),
    );
  }

  return holders;
}
