import { readRecords } from '@heynixie/log/records';
import { vaultKeysDestroyedCodec } from '../record/vault-keys-destroyed-codec';
import type { VaultContext } from '../types';

// The sequence of the newest record that says keys were destroyed, or null when none was
export async function readLastDestroyedSequence(context: VaultContext): Promise<number | null> {
  const [newest] = await readRecords(context.log, {
    afterSequence: 0,
    kinds: [vaultKeysDestroyedCodec.kind],
    order: 'newest',
    limit: 1,
  });

  return newest?.record.sequence ?? null;
}
