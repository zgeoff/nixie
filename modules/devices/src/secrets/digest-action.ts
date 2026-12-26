import type { DigestTx } from './types.ts';

export function digestAction(tx: DigestTx, clientActionID: string): string {
  return tx.fingerprint(`action:${clientActionID}`);
}
