import type { VaultRowReader, VaultTables } from '../types';
import { buildLockKeyDigest } from './build-lock-key-digest';

export interface VaultLock {
  // the vault salt, as base64url
  readonly salt: string;

  // the lock public key as base64url, with the digest that a challenge binds; null while the vault
  // has no lock key pair
  readonly publicKey: string | null;
  readonly lockKey: string | null;
  readonly recoveryKeyID: string | null;
}

// The vault's lock key pair, or null before the vault has a salt
export async function readVaultLock(reader: VaultRowReader): Promise<VaultLock | null> {
  const row = await reader
    .$extendTables<VaultTables>()
    .selectFrom('vault_lock')
    .selectAll()
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  return {
    salt: new Uint8Array(row.salt).toBase64({ alphabet: 'base64url', omitPadding: true }),
    publicKey:
      row.public_key === null
        ? null
        : new Uint8Array(row.public_key).toBase64({ alphabet: 'base64url', omitPadding: true }),
    lockKey: row.public_key === null ? null : buildLockKeyDigest(new Uint8Array(row.public_key)),
    recoveryKeyID: row.recovery_key_id,
  };
}
