import { CHANGE_TRIES } from './constants.ts';

// What a look says that found no trace of a change which reaches nobody: missing, and the change goes
// again, or unknown, and nixie asks the user.
export type AddSilence = (key: string, attempt: number) => 'missing' | 'unknown';

// Counts the silences of each send since nixie started, by the send's key. The first has the change go
// again, and the next one asks. A limit of Google's is no silence and has more tries, so the number of
// the attempt alone can't tell.
export function makeAddSilence(): AddSilence {
  const silentKeys = new Set<string>();

  return (key, attempt) => {
    if (silentKeys.has(key) || attempt >= CHANGE_TRIES) {
      return 'unknown';
    }

    silentKeys.add(key);

    return 'missing';
  };
}
