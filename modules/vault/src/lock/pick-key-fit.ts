interface KeyFields {
  // whether the entry's key is sealed to the lock public key
  readonly isSealed: boolean;
  readonly hasPRF: boolean;
  readonly hasEntryKey: boolean;
}

export type KeyFit = 'entry_key' | 'prf' | 'no_prf' | 'key_mismatch';

// Which key field opens a locked entry: the entry key alone for an entry sealed to the lock public
// key, and the PRF output alone for any other. With neither field, a sealed entry refuses the key,
// and any other refuses for the PRF output that the web client had none of to send.
export function pickKeyFit(fields: KeyFields): KeyFit {
  if (fields.isSealed) {
    return fields.hasEntryKey && !fields.hasPRF ? 'entry_key' : 'key_mismatch';
  }

  if (fields.hasEntryKey) {
    return 'key_mismatch';
  }

  return fields.hasPRF ? 'prf' : 'no_prf';
}
