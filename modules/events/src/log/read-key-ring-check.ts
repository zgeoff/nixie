import type { ReadTransaction } from '@heynixie/storage';
import type { KeyRing, KeyRingCheck } from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';

type StoredKeyRingCheck = KeyRingCheck | { readonly kind: 'bound' };

export function readKeyRingCheck(tx: ReadTransaction, keyRing: KeyRing): Promise<KeyRingCheck>;

export function readKeyRingCheck(
  tx: ReadTransaction,
  keyRing?: KeyRing,
): Promise<StoredKeyRingCheck>;

export async function readKeyRingCheck(
  tx: ReadTransaction,
  keyRing?: KeyRing,
): Promise<StoredKeyRingCheck> {
  const row = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_key_check')
    .select('sealed')
    .where('id', '=', 1)
    .executeTakeFirst();

  if (row === undefined) {
    return { kind: 'unbound' };
  }

  if (keyRing === undefined) {
    return { kind: 'bound' };
  }

  return keyRing.check.matches(row.sealed) ? { kind: 'matched' } : { kind: 'mismatched' };
}
