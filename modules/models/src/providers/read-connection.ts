import type { ReadTx } from '@heynixie/kernel';
import { readAccount } from '../accounts/read-account.ts';
import type { AccountRow } from '../accounts/types.ts';
import { REFUSAL_STANDS_MS } from '../constants.ts';
import type { Credentials, ModelsScope, ProviderState } from '../types.ts';

export interface Connection {
  readonly state: ProviderState;
  readonly ref: string | null;
  readonly row: AccountRow | null;
}

export async function readConnection(
  tx: Pick<ReadTx<ModelsScope>, 'db' | 'wired' | 'nowMs'>,
  connectionID: string,
  credentials: Credentials,
): Promise<Connection> {
  const row = await readAccount(tx, connectionID);

  if (row === undefined) {
    return { state: 'not-connected', ref: null, row: null };
  }

  const list = await credentials[row.provider]?.list(tx);

  const kept = list?.kept.find((item) => item.ref === row.ref);
  let state: ProviderState = 'connected';

  if (kept === undefined) {
    state = 'not-connected';
  } else if (
    kept.isEnded ||
    (row.last_day !== null && Date.parse(`${row.last_day}T00:00:00Z`) + 86_400_000 <= tx.nowMs)
  ) {
    state = 'ended';
  } else if (row.refused_at_ms !== null && tx.nowMs - row.refused_at_ms < REFUSAL_STANDS_MS) {
    state = 'key-refused';
  }

  return { state, ref: kept?.ref ?? null, row };
}
