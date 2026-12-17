export class SendRefusedError extends Error {
  readonly canClear: boolean;

  readonly retryAfterMs: number | null;

  constructor(reason: string, options: SendRefusedOptions = {}) {
    super(reason);

    this.name = 'SendRefusedError';
    this.canClear = options.canClear ?? false;
    this.retryAfterMs = options.retryAfterMs ?? null;
  }
}

interface SendRefusedOptions {
  readonly canClear?: boolean;
  readonly retryAfterMs?: number;
}
