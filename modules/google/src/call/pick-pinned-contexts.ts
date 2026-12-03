import type { ConnectorContext } from '@heynixie/connections/connector';

// The live connections a run may use for a tool: all of them with no pins, otherwise those the pins
// name.
export function pickPinnedContexts(
  live: readonly ConnectorContext[],
  pinned: readonly string[] | undefined,
): readonly ConnectorContext[] {
  return pinned === undefined ? live : live.filter((entry) => pinned.includes(entry.connection));
}

// True when the run's pins leave out the connection, so a call that names it is the decision
// point's to deny and nothing may read the connection's account first.
export function isOutsidePins(connection: string, pinned: readonly string[] | undefined): boolean {
  return pinned !== undefined && !pinned.includes(connection);
}
