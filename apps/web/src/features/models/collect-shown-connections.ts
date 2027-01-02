import type { ShownConnection } from './types.ts';

// Show broken connections first, then the connections in use.
export function collectShownConnections(
  connections: readonly ShownConnection[],
): readonly ShownConnection[] {
  return [
    ...connections.filter((connection) => isBroken(connection)),
    ...connections.filter((connection) => connection.state === 'connected'),
    ...connections.filter((connection) => connection.state === 'not-connected'),
  ];
}

function isBroken(connection: ShownConnection): boolean {
  return connection.state === 'ended' || connection.state === 'key-refused';
}
