import type { DevicesOptions, DevicesService } from '../types.ts';

// A lock pressed again calls off an unlock on its way, so a locked browser can still lock.
const ALWAYS: ReadonlySet<string> = new Set([
  'devices.lock',
  'devices.read-lock',
  'devices.sign-out',
]);

export function makeCanRunLocked(
  whileLocked: NonNullable<DevicesOptions['whileLocked']>,
): DevicesService['canRunLocked'] {
  return (operation, lockedBy) =>
    ALWAYS.has(operation) ||
    whileLocked.some(
      (allowed) =>
        allowed.operation === operation && (allowed.by === 'any' || allowed.by === lockedBy),
    );
}
