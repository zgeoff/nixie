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

// 'nothing' when the refusal proves that the service did nothing. canClear then says that trying again
// later may work. 'unknown' when the service may have done something before it said no. The send then
// ends with the refusal's words, and nothing tries it again.
type SendRefusedOptions =
  | { readonly changed: 'nothing'; readonly canClear?: boolean; readonly retryAfterMs?: number }
  | { readonly changed: 'unknown' };
