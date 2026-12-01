import type { ConnectorContext } from '@heynixie/connections/connector';
import { buildConnectionUnavailable } from '@heynixie/tools/definition';

// The error a call ends with when it names no connection and several are live: the connections to
// name, as the detail of connection_unavailable.
export function buildConnectionChoice(live: readonly ConnectorContext[]) {
  const list = live.map((entry) => `${entry.connection} (${entry.account})`).join(', ');

  return buildConnectionUnavailable(
    undefined,
    `name one of these in the connection argument: ${list}`,
  );
}
