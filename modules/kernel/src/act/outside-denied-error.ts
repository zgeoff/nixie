import type { RulingReason } from '../types.ts';

// Thrown inside a write of a kernel operation's own work, so the write rolls back and the action
// settles as denied.
export class OutsideDeniedError extends Error {
  readonly reason: RulingReason;

  constructor(reason: RulingReason) {
    super(reason.text);

    this.name = 'OutsideDeniedError';
    this.reason = reason;
  }
}
