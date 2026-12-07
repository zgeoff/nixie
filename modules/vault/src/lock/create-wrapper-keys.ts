import type { WriteTransaction } from '@heynixie/log/records';

export interface WrapperKey {
  readonly entryID: string;

  // the credential of the verified tap whose PRF output opened the entry's key
  readonly credentialID: string;

  // the entry's secret key, as that passkey's own wrapper held it
  readonly key: CryptoKey;
}

// The secret key that a tap opened from an entry's own wrapper, by the transaction that opened it
// and the action it opened it for. A key goes with its transaction, so the move in that transaction
// finds it however long the transaction takes, and nothing after the transaction does.
export interface WrapperKeys {
  readonly hold: (tx: WriteTransaction, actionID: string, opened: WrapperKey) => void;
  readonly read: (tx: WriteTransaction, actionID: string) => WrapperKey | null;
}

export function createWrapperKeys(): WrapperKeys {
  const byTransaction = new WeakMap<WriteTransaction, Map<string, WrapperKey>>();

  return {
    hold: (tx, actionID, opened) => {
      const held = byTransaction.get(tx) ?? new Map<string, WrapperKey>();

      held.set(actionID, opened);
      byTransaction.set(tx, held);
    },
    read: (tx, actionID) => byTransaction.get(tx)?.get(actionID) ?? null,
  };
}
