import type { SubjectRef } from '../core-tier/types.ts';

// Thrown inside a write of a kernel operation's own work, so the write rolls back and the action
// settles as failed.
export class OutsideFailedError extends Error {
  // What the reason can quote, so a forget of it takes the reason too.
  readonly reads: readonly SubjectRef[];

  constructor(reason: string, reads: readonly SubjectRef[]) {
    super(reason);

    this.name = 'OutsideFailedError';
    this.reads = reads;
  }
}
