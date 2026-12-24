import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { LOCK_KINDS } from './constants.ts';

const text = z.string().min(1);

const lockClearSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal(LOCK_KINDS.setUp), publicKeyDigest: text }),
  z.object({ kind: z.literal(LOCK_KINDS.recoveryCopySet), version: z.int().positive() }),
  z.object({ kind: z.literal(LOCK_KINDS.copyAdded), passkeyID: text }),
  z.object({ kind: z.literal(LOCK_KINDS.made), lockID: text }),
]);

export type LockClear = z.output<typeof lockClearSchema>;

// What a lock's event says with its payload erased.
export function parseLockClear(
  eventKind: string,
  clear: Readonly<Record<string, unknown>>,
): LockClear {
  return parseStored(eventKind, lockClearSchema, { ...clear, kind: eventKind });
}
