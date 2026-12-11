import { ORPCError } from '@orpc/server';

interface HostErrorOptions {
  readonly message?: string;
  readonly cause: unknown;
}

type HostErrors = Readonly<
  Record<string, (options: HostErrorOptions) => ORPCError<string, unknown>>
>;

export function toHostError(error: unknown, errors: HostErrors): ORPCError<string, unknown> {
  const message = error instanceof Error ? error.message : String(error);
  const code = error instanceof Error && 'code' in error ? error.code : null;
  const buildError = typeof code === 'string' && Object.hasOwn(errors, code) ? errors[code] : null;

  // oRPC 2.0 keeps an empty message, where an error with no message of its own reads as its code's
  const options = message === '' ? { cause: error } : { message, cause: error };

  return buildError === null || buildError === undefined
    ? new ORPCError('INTERNAL_SERVER_ERROR', options)
    : buildError(options);
}
