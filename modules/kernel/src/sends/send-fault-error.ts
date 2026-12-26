// A send's own code failed where nixie asks it how to go on, such as how many tries it gets. Thrown
// in the transaction that asks, so the send waits as it was and is tried again.
export class SendFaultError extends Error {
  constructor(part: string, cause: unknown) {
    super(`${part} failed: ${cause instanceof Error ? cause.message : String(cause)}`);

    this.name = 'SendFaultError';
  }
}
