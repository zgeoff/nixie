import { MalformedResponseError, ORPCError } from '@orpc/client';
import { ERROR_STATUS_MAP } from '../errors/error-status-map.ts';

// A refusal that is no oRPC answer, such as the API's plain-text 403 or a proxy's 502, as the oRPC
// error its HTTP status names, with the status and headers in `data`. Any other error passes
// through, so an answer below 400 that is no oRPC answer stays a failure of the connection.
export function toStatusNamedError(error: unknown): unknown {
  if (!(error instanceof MalformedResponseError) || error.response.status < 400) {
    return error;
  }

  return toStatusError(error.response, error.message, error);
}

interface FailedResponse {
  readonly status: number;
  readonly headers: unknown;
}

// The oRPC error an HTTP status names, so a caller tells a refused session from a fault the same
// way for every request.
export function toStatusError(
  response: FailedResponse,
  message: string,
  cause?: unknown,
): ORPCError<string, { readonly status: number; readonly headers: unknown }> {
  const status = response.status;
  const named = Object.entries(ERROR_STATUS_MAP).find(([, known]) => known === status);

  return new ORPCError(named?.[0] ?? 'MALFORMED_ORPC_ERROR_RESPONSE', {
    message,
    data: { status, headers: response.headers },
    cause,
  });
}
