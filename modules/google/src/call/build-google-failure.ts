import type { ConnectionUnavailable, ConnectorFailure } from '@heynixie/tools/definition';

interface GoogleErrorReply {
  readonly status: number;
  readonly reason: string;

  // Google's own quota answer: 429, or 403 with a rate-limit reason
  readonly isRateLimit: boolean;
  readonly retryAfterMs: number | null;
  readonly unavailable?: ConnectionUnavailable;
}

export function buildGoogleFailure(reply: GoogleErrorReply): ConnectorFailure {
  if (reply.unavailable !== undefined) {
    return { code: 'connection_unavailable', unavailable: reply.unavailable };
  }

  const code = pickCode(reply);

  return {
    code,
    status: reply.status,
    ...(reply.isRateLimit && reply.retryAfterMs !== null
      ? { retryAfterMs: reply.retryAfterMs }
      : {}),
    detail: reply.reason,
  };
}

function pickCode(reply: GoogleErrorReply): 'rate_limited' | 'failed' | 'refused' {
  if (reply.isRateLimit) {
    return 'rate_limited';
  }

  return reply.status >= 500 ? 'failed' : 'refused';
}
