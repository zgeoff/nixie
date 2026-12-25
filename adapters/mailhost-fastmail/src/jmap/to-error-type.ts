// The error types that RFC 8620 and RFC 8621 name.
const KNOWN: ReadonlySet<string> = new Set([
  'accountNotFound',
  'accountNotSupportedByMethod',
  'accountReadOnly',
  'alreadyExists',
  'anchorNotFound',
  'blobNotFound',
  'cannotCalculateChanges',
  'forbidden',
  'forbiddenFrom',
  'forbiddenMailFrom',
  'forbiddenToSend',
  'invalidArguments',
  'invalidEmail',
  'invalidPatch',
  'invalidProperties',
  'invalidRecipients',
  'invalidResultReference',
  'noRecipients',
  'notFound',
  'overQuota',
  'rateLimit',
  'requestTooLarge',
  'serverFail',
  'serverPartialFail',
  'serverUnavailable',
  'stateMismatch',
  'tooLarge',
  'tooManyRecipients',
  'unknownMethod',
  'unsupportedFilter',
  'unsupportedSort',
]);

// Any other text is the server's own, so it never reaches a reason.
export function toErrorType(text: string | undefined): string {
  return text !== undefined && KNOWN.has(text) ? text : 'unknown';
}
