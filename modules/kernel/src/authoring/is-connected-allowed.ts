import { CONNECTED_LIMIT } from './connected.ts';
import type { UseLimit } from './is-use-allowed.ts';

interface ConnectedOperation {
  readonly name: string;
  readonly feature: string;
}

// Whether work under these limits may use an operation of a connected feature: each limit on them
// lists the operation or its feature.
export function isConnectedAllowed(
  onlyUses: readonly UseLimit[],
  operation: ConnectedOperation,
): boolean {
  return onlyUses.every(
    (limit) =>
      limit.type !== CONNECTED_LIMIT ||
      limit.in.includes(operation.name) ||
      limit.in.includes(operation.feature),
  );
}
