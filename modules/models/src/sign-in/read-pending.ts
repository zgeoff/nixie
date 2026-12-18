import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { ModelsScope } from '../types.ts';

const startedPayload = z.object({ address: z.string(), code: z.string(), handle: z.string() });

interface PendingBase {
  readonly subjectID: string;
  readonly expiresAtMs: number;
}

// asked: no code came yet.
export type Pending =
  | (PendingBase & { readonly state: 'asked' })
  | (PendingBase &
      z.infer<typeof startedPayload> & { readonly state: 'waiting'; readonly everyMs: number });

// The provider's sign-in under way, one whose time ran out too, or null.
export async function readPending(
  tx: ReadTx<ModelsScope>,
  provider: string,
): Promise<Pending | null> {
  const row = await tx.db
    .selectFrom('models_sign_in')
    .selectAll()
    .where('provider', '=', provider)
    .where('state', '<>', 'failed')
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const base = { subjectID: row.subject_id, expiresAtMs: row.expires_at_ms };

  if (row.state === 'asked') {
    return { ...base, state: 'asked' };
  }

  const opened = await tx.readPayload(row.event_id);

  return opened.kind === 'present'
    ? {
        ...base,
        ...startedPayload.parse(opened.payload),
        state: 'waiting',
        everyMs: row.every_ms,
      }
    : null;
}
