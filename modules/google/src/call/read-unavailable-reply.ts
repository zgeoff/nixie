import type { ConnectorContext } from '@heynixie/connections/connector';
import type { ConnectionUnavailable } from '@heynixie/tools/definition';

// A 401 can follow a refresh that found the grant revoked, which marks the connection as needing
// consent while the call is in flight. The reply then carries what the model learns, so the failure
// is connection_unavailable with its reconnect link and not a refusal.
export async function readUnavailableReply(
  context: ConnectorContext,
  status: number,
): Promise<{ readonly unavailable?: ConnectionUnavailable; readonly reason?: string }> {
  if (status !== 401) {
    return {};
  }

  const unavailable = await context.readUnavailable(true);

  if (unavailable?.status === 'failing') {
    return { reason: 'Google could not refresh this connection. Try again later.' };
  }

  return unavailable === null ? {} : { unavailable };
}
