// The path of the client page where the user reconnects a connection, or the connections page
// when no connection is in question.
export function buildReconnectPath(connection?: string): string {
  return connection === undefined
    ? '/settings/connections'
    : `/settings/connections/${encodeURIComponent(connection)}`;
}
