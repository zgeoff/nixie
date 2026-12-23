import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { BackupEvent } from '../types.ts';

const set = z.int().positive();

const storedStaged = z.object({
  set,
  logSeq: z.int().nonnegative(),
  why: z.enum(['schedule', 'forget', 'asked']),
});

const storedReceived = z.object({
  set,
  outcome: z.enum(['published', 'failed']),
  failure: z.string().nullable(),
});

const storedWithdrawn = z.object({ set });

const storedChecked = z.object({
  outcome: z.enum(['opens', 'broken', 'no-answer']),
  reason: z.string().nullable(),
});

// The one reader of each backups event. It takes every shape a kept store holds and gives today's,
// and throws UnreadableEventError for one that doesn't fit.
export function parseBackupEvent(kind: string, payload: JsonObject): BackupEvent {
  return match(kind)
    .returnType<BackupEvent>()
    .with('backups.asked', (named) => ({ kind: named }))
    .with('backups.staged', (named) => ({
      kind: named,
      payload: parseStored(named, storedStaged, payload),
    }))
    .with('backups.received', (named) => ({
      kind: named,
      payload: parseStored(named, storedReceived, payload),
    }))
    .with('backups.withdrawn', (named) => ({
      kind: named,
      payload: parseStored(named, storedWithdrawn, payload),
    }))
    .with('backups.checked', (named) => ({
      kind: named,
      payload: parseStored(named, storedChecked, payload),
    }))
    .otherwise(() => {
      throw new Error(`${kind} is not a backups event kind`);
    });
}
