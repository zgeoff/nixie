// A failure of a call to the JMAP server. Its reason never holds the token or any text that the
// server wrote, so it can reach a log line or a tool result.
export class JMAPError extends Error {
  readonly type: string | null;

  readonly retryAfterMs: number | null;

  constructor(
    reason: string,
    options: { readonly type?: string; readonly retryAfterMs?: number | null } = {},
  ) {
    super(reason);

    this.name = 'JMAPError';
    this.type = options.type ?? null;
    this.retryAfterMs = options.retryAfterMs ?? null;
  }
}
