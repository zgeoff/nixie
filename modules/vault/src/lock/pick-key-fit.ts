interface KeyFields {
  // whether the entry's key is sealed to the lock public key
  readonly isSealed: boolean;
  readonly hasPRF: boolean;
  readonly hasEntryKey: boolean;
}

export type KeyFit = 'entry_key' | 'prf' | 'no_prf' | 'key_mismatch';

// Which key field opens a locked entry. An entry sealed to the lock public key takes the entry key
// alone, and any other locked entry takes the PRF output alone. A call that brings no field for such
// an entry keeps the refusal it had before the lock key pair existed.
export function pickKeyFit(fields: KeyFields): KeyFit {
  if (fields.isSealed) {
    return fields.hasEntryKey && !fields.hasPRF ? 'entry_key' : 'key_mismatch';
  }

  if (fields.hasEntryKey) {
    return 'key_mismatch';
  }

  return fields.hasPRF ? 'prf' : 'no_prf';
}
