import { createRecordKey, removeRecordKey } from '@heynixie/log/records';
import { sealValue } from '../seal/seal-value';
import type { VaultContext } from '../types';

export interface MintedValue {
  readonly keyID: string;
  readonly sealed: Uint8Array<ArrayBuffer>;
}

// Makes a key in the key store and seals the value under it. The caller saves the sealed bytes with
// a record that names the key, and removes the key when that write does not commit.
export async function mintSealedValue(
  context: VaultContext,
  column: 'label' | 'secret',
  value: string,
): Promise<MintedValue> {
  const minted = await createRecordKey(context.log);
  const sealed = await sealValue(minted.key, { keyID: minted.keyID, column }, value);

  return { keyID: minted.keyID, sealed };
}

export async function removeMintedKeys(
  context: VaultContext,
  keyIDs: readonly string[],
): Promise<void> {
  for (const keyID of keyIDs) {
    await removeRecordKey(context.log, keyID);
  }
}
