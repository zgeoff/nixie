import type { WriteTx } from '@heynixie/kernel';
import { WAIT_KINDS, WAIT_SUBJECT_TYPE } from '../constants.ts';
import { SUBJECT_LIST } from '../state/thread-schemas.ts';
import type { ThreadsScope } from '../types.ts';
import { pickStandingCause } from './pick-standing-cause.ts';
import type { TriggerTargets } from './types.ts';

export async function writeStandingCauses(
  tx: WriteTx<ThreadsScope>,
  findGrant: NonNullable<TriggerTargets['readStepGrant']>,
): Promise<void> {
  const waits = await tx.db
    .selectFrom('threads_waits')
    .select(['wait_id', 'cause', 'set_by'])
    .where('owner', '=', 'thread')
    .where('set_by', 'is not', null)
    .where('is_forgotten', '=', 0)
    .execute();

  for (const wait of waits) {
    const grant = wait.set_by === null ? null : findGrant(wait.set_by);
    const saved = SUBJECT_LIST.parse(JSON.parse(wait.cause));
    const cause = pickStandingCause(saved, grant);

    if (cause.length === saved.length) {
      continue;
    }

    const state = await tx.readCauseState(saved);

    if (state.stopped === null) {
      await tx.append({
        kind: WAIT_KINDS.rebound,
        subject: { type: WAIT_SUBJECT_TYPE, id: wait.wait_id },
        clear: { cause: cause.map((entry) => ({ type: entry.type, id: entry.id })) },
      });
    }
  }
}
