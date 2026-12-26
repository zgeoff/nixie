import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { THREAD_SUBJECT_TYPE } from '../constants.ts';
import { RESTORED_THREADS } from '../state/thread-schemas.ts';
import type { ThreadsScope } from '../types.ts';
import type { Restored } from './types.ts';

const input = z.strictObject({});

const cutThread = z.strictObject({
  threadID: field.id(THREAD_SUBJECT_TYPE),
  kind: z.string(),
  hasOpenRun: z.boolean(),
  hasOpenStep: z.boolean(),
  openActions: z.int(),
});

const restored = z.strictObject({ copiedAtMs: field.time(), threads: z.array(cutThread) });
const output = restored.nullable();

export type ReadRestoredOperation = Operation<ThreadsScope, z.infer<typeof input>, Restored | null>;

// Shows what the last restore cut, the same before and after the user resumes nixie.
export function buildReadRestored(): ReadRestoredOperation {
  return {
    description:
      'Returns when the copy this store was restored from was made, and each thread that was in the middle of something then, or null for a store that was never restored.',
    input,
    output,
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'See what a restore cut', fields: [] }),
    apply: async (tx) => {
      const row = await tx.db
        .selectFrom('threads_restored')
        .selectAll()
        .orderBy('seq', 'desc')
        .limit(1)
        .executeTakeFirst();

      if (row === undefined) {
        return done(null);
      }

      const threads = RESTORED_THREADS.parse(JSON.parse(row.threads));

      return done({ copiedAtMs: row.copied_at_ms, threads });
    },
  };
}
