// Fastmail failed in a way that leaves open what it did.
export class StatusError extends Error {
  // How long it asked to be left alone, or null.
  readonly retryAfterMs: number | null;

  constructor(reason: string, retryAfterMs: number | null) {
    super(reason);

    this.name = 'StatusError';
    this.retryAfterMs = retryAfterMs;
  }
}
