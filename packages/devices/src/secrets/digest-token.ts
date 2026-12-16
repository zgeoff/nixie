import type { WriteTx } from '@heynixie/core';

export function digestToken(tx: WriteTx, token: string): string {
  return tx.fingerprint(`token:${token}`);
}
