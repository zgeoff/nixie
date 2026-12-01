import type { ConnectorContext } from '@heynixie/connections/connector';
import type { JSONObject } from '@heynixie/log/records';
import type { InputResolution } from '@heynixie/tools/definition';
import { buildConnectionUnavailable } from '@heynixie/tools/definition';

// Names a live connection in the call's input, or ends the call as connection_unavailable when the
// connection's status stops its calls.
export async function resolveLiveConnection(
  live: ConnectorContext,
  input: JSONObject,
): Promise<InputResolution> {
  const unavailable = await live.readUnavailable();

  return unavailable === null
    ? { status: 'ok', input: { ...input, connection: live.connection } }
    : buildConnectionUnavailable(unavailable);
}
