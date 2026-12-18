import type { DescriptionField } from '../types.ts';

// What an attempt needs from the user before it can go on, such as a code a shop sent them. Each line
// with an edit is one the user fills in, and the next attempt gets what they gave as context.given.
export interface HeldAsk {
  readonly fields: readonly DescriptionField[];
}

// Thrown by an attempt that changed nothing yet, because it needs the user first, such as a fresh tap
// or an answer. The kernel puts the reason in a question, and an approval starts another attempt.
export class SendHeldError extends Error {
  readonly ask: HeldAsk | null;

  constructor(reason: string, ask: HeldAsk | null = null) {
    super(reason);

    this.name = 'SendHeldError';
    this.ask = ask;
  }
}
