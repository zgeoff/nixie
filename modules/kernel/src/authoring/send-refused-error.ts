// Thrown by an attempt that the service refused, so nothing was sent.
export class SendRefusedError extends Error {
  readonly canClear: boolean;

  readonly retryAfterMs: number | null;

  readonly mayHaveChanged: boolean;

  constructor(reason: string, options: SendRefusedOptions = {}) {
    super(reason);

    this.name = 'SendRefusedError';
    this.canClear = options.canClear ?? false;
    this.retryAfterMs = options.retryAfterMs ?? null;
    this.mayHaveChanged = options.mayHaveChanged ?? false;
  }
}

interface SendRefusedOptions {
  readonly canClear?: boolean;
  readonly retryAfterMs?: number;

  // The service failed in words of its own, and may have changed something first. The send ends with
  // those words, and nothing tries it again.
  readonly mayHaveChanged?: true;
}
