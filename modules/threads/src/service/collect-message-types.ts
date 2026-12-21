import type { InstalledUse } from '@heynixie/kernel';
import { THREADS_SERVICE } from '../constants.ts';
import { OWN_TYPES } from '../messages/own-types.ts';
import type { AnyMessageType } from '../types.ts';
import { attachKey, pickAttachable } from './attach-key.ts';

// Each message type under the name it is stored by, so a step can tell what a message says.
export function collectMessageTypes(
  uses: readonly InstalledUse[],
): ReadonlyMap<string, AnyMessageType> {
  const own = Object.entries(OWN_TYPES).map(
    ([name, type]) => [`${THREADS_SERVICE}.${name}`, type] as const,
  );

  const declared = uses.flatMap((installed) =>
    Object.entries(pickAttachable(installed)[attachKey].types).map(
      ([name, type]) => [`${installed.feature}.${name}`, type] as const,
    ),
  );

  return new Map<string, AnyMessageType>([...own, ...declared]);
}
