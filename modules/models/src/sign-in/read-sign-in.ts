import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { ModelsScope } from '../types.ts';
import { readPending } from './read-pending.ts';

// What the page shows of a sign-in with a code.
export const signInOutput = z.object({
  // The button was pressed, and the code is on its way.
  isStarting: z.boolean(),

  // The code to enter, and where, while a sign-in waits for the user.
  waiting: z.object({ address: z.string(), code: z.string(), expiresAtMs: z.int() }).nullable(),

  // Why the last try failed, in words for the user.
  problem: z.string().nullable(),
});

const failedPayload = z.object({ reason: z.string() });

export async function readSignIn(
  tx: ReadTx<ModelsScope>,
  provider: string,
): Promise<z.infer<typeof signInOutput>> {
  const pending = await readPending(tx, provider);

  const live = pending !== null && pending.expiresAtMs > tx.nowMs ? pending : null;

  const failed = await tx.db
    .selectFrom('models_sign_in')
    .select('event_id')
    .where('provider', '=', provider)
    .where('state', '=', 'failed')
    .executeTakeFirst();

  const opened = failed === undefined ? null : await tx.readPayload(failed.event_id);

  return {
    isStarting: live?.state === 'asked',
    waiting:
      live?.state === 'waiting'
        ? { address: live.address, code: live.code, expiresAtMs: live.expiresAtMs }
        : null,
    problem: opened?.kind === 'present' ? failedPayload.parse(opened.payload).reason : null,
  };
}
