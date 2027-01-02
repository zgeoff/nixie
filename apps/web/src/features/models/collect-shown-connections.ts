import type { ShownConnection } from './types.ts';

// The accounts that need the user come first, the worst at the top, and then each by its name.
export function collectShownConnections(
  connections: readonly ShownConnection[],
): readonly ShownConnection[] {
  return connections.toSorted(
    (left, right) =>
      pickPlace(left) - pickPlace(right) || left.label.localeCompare(right.label, 'en'),
  );
}

function pickPlace(connection: ShownConnection): number {
  if (connection.state === 'ended' || connection.state === 'key-refused') {
    return 0;
  }

  if (connection.signIn !== null) {
    return 1;
  }

  return connection.state === 'not-connected' ? 2 : 3;
}
