interface EntryStateRow {
  readonly state: string;
  readonly is_locked: number;
}

export type EntryState = 'not_found' | 'forgotten' | 'not_locked' | 'locked';

// Where an entry stands for a call that opens a locked entry's key. A forgotten entry counts as
// forgotten whether or not it was locked.
export function pickEntryState(entry: EntryStateRow | undefined): EntryState {
  if (entry === undefined) {
    return 'not_found';
  }

  if (entry.state === 'forgotten') {
    return 'forgotten';
  }

  return entry.is_locked === 0 ? 'not_locked' : 'locked';
}
