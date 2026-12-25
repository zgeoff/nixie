// Thrown by an attempt that the service refused.
export class SendRefusedError extends Error {
  readonly changed: 'nothing' | 'unknown';

  readonly canClear: boolean;

  readonly retryAfterMs: number | null;

  constructor(reason: string, options: SendRefusedOptions) {
    super(reason);

    this.name = 'SendRefusedError';
    this.changed = options.changed;
    this.canClear = options.changed === 'nothing' && options.canClear === true;
    this.retryAfterMs = options.changed === 'nothing' ? (options.retryAfterMs ?? null) : null;
  }
}

type SendRefusedOptions =
  // The refusal proves that the service did nothing. canClear says that trying again later may work.
  | { readonly changed: 'nothing'; readonly canClear?: boolean; readonly retryAfterMs?: number }

  // The service may have done something before it said no. The send ends with the refusal's words, and
  // nothing tries it again.
  | { readonly changed: 'unknown' };
