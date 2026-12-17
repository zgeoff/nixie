import type { WriteTx } from '@heynixie/core';

export function digestAction(tx: WriteTx, clientActionID: string): string {
  return tx.fingerprint(`action:${clientActionID}`);
}
