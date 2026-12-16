interface MockLockedEntry {
  // the entry key as the server sealed it to the lock public key; null for any other entry
  readonly sealedEntryKey: string | null;

  // the entry key in the clear, which only the mock holds
  readonly entryKey: string | null;
}

interface MockKeyAnswer {
  readonly prf?: unknown;
  readonly entryKey?: string | undefined;
}

// What the mock refuses a call that opens a locked entry with, as the server does: an entry sealed
// to the lock public key opens with its entry key alone, and any other locked entry with a PRF
// output alone. Null when the answer fits and opens the entry.
export function pickMockKeyRefusal(
  entry: MockLockedEntry,
  answer: MockKeyAnswer,
): 'KEY_MISMATCH' | 'NO_PRF' | null {
  if (entry.sealedEntryKey !== null) {
    return answer.prf === undefined && answer.entryKey === entry.entryKey ? null : 'KEY_MISMATCH';
  }

  if (answer.entryKey !== undefined) {
    return 'KEY_MISMATCH';
  }

  return answer.prf === undefined ? 'NO_PRF' : null;
}
