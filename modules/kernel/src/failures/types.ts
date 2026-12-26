import type { ErrorFields } from '@heynixie/logger';
import type { ActionID } from '../types.ts';

// A send that waits because the rules can't be checked. An action sends at most once, so the action
// names its send.
interface WaitingSend {
  readonly actionID: ActionID;
  readonly operation: string;
}

// One failure of background work: a worker's round, or a check of the rules before a send.
export interface WorkFailure {
  readonly worker: string;
  readonly reason: string;

  // What a line of the log may say of it.
  readonly error: ErrorFields;
  readonly send?: WaitingSend;

  // Nothing tries the work again.
  readonly notRetried?: true;
}
