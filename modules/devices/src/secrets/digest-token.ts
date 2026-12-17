import type { DigestTx } from './types.ts';

export function digestToken(tx: DigestTx, token: string): string {
  return tx.fingerprint(`token:${token}`);
}
