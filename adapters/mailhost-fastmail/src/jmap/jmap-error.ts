import { SendRefusedError } from '@heynixie/kernel';

interface JMAPErrorOptions {
  // The error type of the answer, such as cannotCalculateChanges.
  readonly type?: string;
  readonly canClear?: boolean;
  readonly retryAfterMs?: number | null;
}

// Fastmail did nothing that it was asked. The reason holds no text that the server wrote, so it can
// reach a log line or the assistant.
export class JMAPError extends SendRefusedError {
  readonly type: string | null;

  constructor(reason: string, options: JMAPErrorOptions = {}) {
    const retryAfterMs = options.retryAfterMs ?? null;

    super(reason, {
      changed: 'nothing',
      canClear: options.canClear ?? false,
      ...(retryAfterMs === null ? {} : { retryAfterMs }),
    });

    this.name = 'JMAPError';
    this.type = options.type ?? null;
  }
}
