import type { SubjectRef } from '../core-tier/types.ts';
import { PRIVATE_REASON } from './constants.ts';

export interface HiddenReason {
  // The words of the error that this stands in for.
  readonly text: string;

  // What the words can quote, so a forget of it takes them too.
  readonly sources: readonly SubjectRef[];
}

// Stands in for an error whose words can quote a private line, wherever anyone may read why work
// failed. Its message says only that the reason is private.
export class PrivateReasonError extends Error {
  readonly hidden: HiddenReason;

  constructor(hidden: HiddenReason) {
    super(PRIVATE_REASON);

    this.name = 'PrivateReasonError';
    this.hidden = hidden;
  }
}
