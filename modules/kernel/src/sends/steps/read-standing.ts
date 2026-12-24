import { toTagged } from '@zgeoff/std';
import { readIsActionForgotten } from '../../act/read-is-action-forgotten.ts';
import type { KernelWriteTx } from '../../kernel-parts.ts';
import type { ActionID } from '../../types.ts';
import type { SendRow, SendsDeps } from '../types.ts';

export interface SendStanding {
  readonly isForgotten: boolean;

  // The work that asked for it was stopped, so no attempt follows the one that is out.
  readonly isStopped: boolean;

  // It was stopped after the user last chose to send it again, so work that goes on ends too.
  readonly isStoppedSinceRetry: boolean;
}

export async function readStanding(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
): Promise<SendStanding> {
  const isForgotten = await readIsActionForgotten(
    deps.context.log,
    ktx,
    toTagged<ActionID>(row.action_id),
  );

  const action = await deps.parts().actions.readActionFacts(ktx, toTagged<ActionID>(row.action_id));

  let stoppedAtMs: number | null = null;

  for (const subject of action?.cause ?? []) {
    const stop = await ktx.db
      .selectFrom('kernel_stopped_causes')
      .select('stopped_at_ms')
      .where('cause_type', '=', subject.type)
      .where('cause_id', '=', subject.id)
      .executeTakeFirst();

    if (stop !== undefined) {
      stoppedAtMs = Math.max(stoppedAtMs ?? 0, stop.stopped_at_ms);
    }
  }

  // At the same time as the retry, either may have come first, and the stop is the safe reading.
  return {
    isForgotten,
    isStopped: stoppedAtMs !== null,
    isStoppedSinceRetry:
      stoppedAtMs !== null &&
      (row.owner_retry_at_ms === null || stoppedAtMs >= row.owner_retry_at_ms),
  };
}
