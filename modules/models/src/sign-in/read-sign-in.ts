import type { ActionID, ReadTx } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { ModelsScope } from '../types.ts';

const startedPayload = z.object({ address: z.string(), code: z.string(), handle: z.string() });
const failedPayload = z.object({ reason: z.string() });

interface KnownSignIn {
  readonly subjectID: string;
  readonly actionID: ActionID;
}

// asked: no code came yet.
export type KeptSignIn =
  | (KnownSignIn & { readonly state: 'asked'; readonly endsAtMs: number })
  | (KnownSignIn &
      z.infer<typeof startedPayload> & {
        readonly state: 'waiting';
        readonly everyMs: number;
        readonly endsAtMs: number;
      })
  | (KnownSignIn & { readonly state: 'failed'; readonly reason: string });

// The provider's last sign-in with a code, one whose time ran out too. null once it was kept, or
// when the provider had none.
export async function readSignIn(
  tx: Pick<ReadTx<ModelsScope>, 'db' | 'readPayload'>,
  provider: string,
): Promise<KeptSignIn | null> {
  const row = await tx.db
    .selectFrom('models_sign_ins')
    .selectAll()
    .where('provider', '=', provider)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const known = { subjectID: row.subject_id, actionID: toTagged<ActionID>(row.action_id) };

  if (row.state === 'asked') {
    return { ...known, state: 'asked', endsAtMs: row.ends_at_ms ?? 0 };
  }

  const opened = await tx.readPayload(row.event_id);

  if (opened.kind !== 'present') {
    return null;
  }

  return match(row.state)
    .returnType<KeptSignIn>()
    .with('waiting', (state) => ({
      ...known,
      ...startedPayload.parse(opened.payload),
      state,
      everyMs: row.every_ms ?? 0,
      endsAtMs: row.ends_at_ms ?? 0,
    }))
    .with('failed', (state) => ({ ...known, ...failedPayload.parse(opened.payload), state }))
    .exhaustive();
}
