import { MailHostError } from '@heynixie/mail';

// A failure of a call to the JMAP server. Its reason never holds the token or any text that the
// server wrote, so it can reach a log line or a tool result.
export class JMAPError extends MailHostError {
  readonly type: string | null;

  constructor(
    reason: string,
    options: { readonly type?: string; readonly afterMs?: number | null } = {},
  ) {
    super(reason, { afterMs: options.afterMs ?? null });

    this.name = 'JMAPError';
    this.type = options.type ?? null;
  }
}

// A JMAP error type is a short word such as cannotCalculateChanges. Any other text is the server's
// own, so it never reaches a reason.
export function toErrorType(text: string): string {
  return /^[A-Za-z]{1,64}$/u.test(text) ? text : 'unknown';
}
