// Thrown by an attempt that contacted nobody, because it needs the user first, such as a fresh tap.
// The kernel puts the reason in a question, and an approval starts another attempt.
export class SendHeldError extends Error {
  constructor(reason: string) {
    super(reason);

    this.name = 'SendHeldError';
  }
}
