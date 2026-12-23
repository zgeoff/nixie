import type { Ruling } from '../types.ts';

type Denial = Exclude<Ruling, { kind: 'allow' }>;

// Thrown inside a write of a kernel operation's own work, so the write rolls back and the action
// settles as denied.
export class OutsideDeniedError extends Error {
  readonly ruling: Denial;

  constructor(ruling: Denial) {
    super(ruling.reason.text);

    this.name = 'OutsideDeniedError';
    this.ruling = ruling;
  }
}
