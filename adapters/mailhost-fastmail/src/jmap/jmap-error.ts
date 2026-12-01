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

// The error types that RFC 8620 and RFC 8621 name. Any other text is the server's own, so it never
// reaches a reason.
const knownErrorTypes: ReadonlySet<string> = new Set([
  'serverUnavailable',
  'serverFail',
  'serverPartialFail',
  'unknownMethod',
  'invalidArguments',
  'invalidResultReference',
  'forbidden',
  'accountNotFound',
  'accountNotSupportedByMethod',
  'accountReadOnly',
  'overQuota',
  'tooLarge',
  'rateLimit',
  'notFound',
  'invalidPatch',
  'willDestroy',
  'invalidProperties',
  'singleton',
  'alreadyExists',
  'requestTooLarge',
  'stateMismatch',
  'cannotCalculateChanges',
  'anchorNotFound',
  'unsupportedSort',
  'unsupportedFilter',
  'tooManyChanges',
  'mailboxHasChild',
  'mailboxHasEmail',
  'blobNotFound',
  'tooManyKeywords',
  'tooManyMailboxes',
  'invalidEmail',
  'tooManyRecipients',
  'noRecipients',
  'invalidRecipients',
  'forbiddenMailFrom',
  'forbiddenFrom',
  'forbiddenToSend',
  'cannotUnsend',
]);

export function toErrorType(text: string): string {
  return knownErrorTypes.has(text) ? text : 'unknown';
}
