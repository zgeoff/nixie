// A failure of a call to the mail host, with the time that the host asks the source to wait before
// it calls again, when the host names one. The source logs its message, so it never holds a secret.
export class MailHostError extends Error {
  readonly afterMs: number | null;

  constructor(reason: string, options: { readonly afterMs?: number | null } = {}) {
    super(reason);

    this.name = 'MailHostError';
    this.afterMs = options.afterMs ?? null;
  }
}
