import { SendRefusedError } from '@heynixie/kernel';
import { CHANGE_TRIES } from './constants.ts';

export interface Silences {
  // Takes what an attempt threw. A plain refusal that clears has more tries, and is no silence.
  readonly addFailure: (key: string, error: unknown) => void;

  // What a look says that found no trace of a change which reaches nobody: missing, and the change goes
  // again, or unknown, and nixie asks the user.
  readonly pickAnswer: (key: string, attempt: number) => 'missing' | 'unknown';
}

// Tells the first silence of a send from the second. Every attempt that Google didn't refuse was silent.
// The kernel keeps the number of the attempt across a restart and the refusals live here, so a restart
// can only make nixie ask sooner.
export function makeSilences(): Silences {
  const refusals = new Map<string, number>();

  return {
    addFailure: (key, error) => {
      if (error instanceof SendRefusedError && error.canClear) {
        const send = pickSend(key);

        refusals.set(send, (refusals.get(send) ?? 0) + 1);
      }
    },
    pickAnswer: (key, attempt) => {
      const silent = attempt - (refusals.get(pickSend(key)) ?? 0);

      return silent > 1 || attempt >= CHANGE_TRIES ? 'unknown' : 'missing';
    },
  };
}

// A send gets a new key after each plain refusal, and the part before the first dot stays.
function pickSend(key: string): string {
  return key.split('.')[0] ?? key;
}
