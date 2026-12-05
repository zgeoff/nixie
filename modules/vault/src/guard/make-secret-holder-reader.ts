import type { Log } from '@heynixie/log/records';
import { parseOrigins } from '../entry/parse-origins';
import { readSealedValue } from '../seal/read-sealed-value';
import type { VaultTables } from '../types';
import { collectGuardedSecrets } from './collect-guarded-secrets';
import type { GuardedSecret } from './collect-guarded-secrets';

export interface SecretHolder extends GuardedSecret {
  readonly origins: readonly string[];
}

// Each entry that holds a secret, opened, with the origins that may carry it. A key ID names one
// value for good, so each opened secret is kept by its key ID, and a forgotten entry's drops out.
export interface SecretHolderReader {
  readonly read: () => Promise<readonly SecretHolder[]>;
}

export function makeSecretHolderReader(
  log: Pick<Log, 'writer' | 'deploymentKey'>,
  readHeld: () => Promise<readonly SecretHolder[]> = () => Promise.resolve([]),
): SecretHolderReader {
  const opened = new Map<string, string | null>();

  return {
    read: async () => {
      const rows = await log.writer.db
        .$extendTables<VaultTables>()
        .selectFrom('vault_entries')
        .select(['secret_key_id', 'origins', 'kind'])
        .where('state', '!=', 'forgotten')
        .where('is_locked', '=', 0)
        .execute();

      const live = new Set(rows.map((row) => row.secret_key_id));

      for (const keyID of opened.keys()) {
        if (!live.has(keyID)) {
          opened.delete(keyID);
        }
      }

      const holders = await Promise.all(
        rows.map(async (row) => {
          if (!opened.has(row.secret_key_id)) {
            const value = await readSealedValue(log, row.secret_key_id, 'secret');

            opened.set(row.secret_key_id, value);
          }

          const secret = opened.get(row.secret_key_id) ?? null;

          if (secret === null) {
            return [];
          }

          const origins = parseOrigins(row.origins);

          return collectGuardedSecrets(row.kind, secret).map((guarded) => ({
            secret: guarded.secret,
            isCardCode: guarded.isCardCode,
            origins,
          }));
        }),
      );

      return [...holders.flat(), ...(await readHeld())];
    },
  };
}
