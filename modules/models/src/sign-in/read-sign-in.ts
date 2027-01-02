import type { ActionID, ReadTx } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { ModelsScope } from '../types.ts';
import { parseFailedPayload } from './parse-failed-payload.ts';
import { parseStartedPayload } from './parse-started-payload.ts';
import type { StartedPayload } from './parse-started-payload.ts';

interface KnownSignIn {
  readonly revision: number;
  readonly subjectID: string;
  readonly actionID: ActionID;
}

// asked: no code came yet.
export type KeptSignIn =
  | (KnownSignIn & { readonly state: 'asked'; readonly endsAtMs: number })
  | (KnownSignIn &
      StartedPayload & {
        readonly state: 'waiting';
        readonly everyMs: number;
        readonly endsAtMs: number;
      })
  | (KnownSignIn & { readonly state: 'failed'; readonly reason: string });

// The provider's last sign-in with a code, one whose time ran out too. null once it was kept, or
// when the provider had none.
export async function readSignIn(
  tx: Pick<ReadTx<ModelsScope>, 'db' | 'readPayload'>,
  connectionID: string,
): Promise<KeptSignIn | null> {
  const row = await tx.db
    .selectFrom('models_attempts')
    .selectAll()
    .where('connection_id', '=', connectionID)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const known = {
    revision: row.revision,
    subjectID: row.subject_id,
    actionID: toTagged<ActionID>(row.action_id),
  };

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
      ...parseStartedPayload(opened.payload),
      state,
      everyMs: row.every_ms ?? 0,
      endsAtMs: row.ends_at_ms ?? 0,
    }))
    .with('failed', (state) => ({ ...known, ...parseFailedPayload(opened.payload), state }))
    .exhaustive();
}
