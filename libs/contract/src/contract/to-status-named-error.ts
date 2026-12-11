import { COMMON_ERROR_STATUS_MAP, MalformedResponseError, ORPCError } from '@orpc/client';

// A refusal that is no oRPC answer, such as the API's plain-text 403 or a proxy's 502, as the oRPC
// error its HTTP status names, with the status and headers in `data`. Any other error passes
// through, so an answer below 400 that is no oRPC answer stays a failure of the connection.
export function toStatusNamedError(error: unknown): unknown {
  if (!(error instanceof MalformedResponseError) || error.response.status < 400) {
    return error;
  }

  const status = error.response.status;
  const named = Object.entries(COMMON_ERROR_STATUS_MAP).find(([, known]) => known === status);

  return new ORPCError(named?.[0] ?? 'MALFORMED_ORPC_ERROR_RESPONSE', {
    message: error.message,
    data: { status, headers: error.response.headers },
    cause: error,
  });
}
