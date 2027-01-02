import { toTagged } from '@zgeoff/std';
import { readIntactEnvelopes } from '../../act/read-intact-envelopes.ts';
import { readIsActionForgotten } from '../../act/read-is-action-forgotten.ts';
import { withActorLifetime } from '../../actors/with-actor-lifetime.ts';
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

  const stops: { readonly stopped_at_ms: number; readonly event_id: string }[] = [];
  const causes = action === null ? [] : withActorLifetime(action.actorID, action.cause);

  for (const subject of causes) {
    const stop = await ktx.db
      .selectFrom('kernel_stopped_causes')
      .select(['stopped_at_ms', 'event_id'])
      .where('cause_type', '=', subject.type)
      .where('cause_id', '=', subject.id)
      .executeTakeFirst();

    if (stop !== undefined) {
      stops.push(stop);
    }
  }

  const read = await readIntactEnvelopes(
    deps.context.log,
    ktx.tx,
    stops.map((stop) => stop.event_id),
  );

  // The clock may have moved back since the retry, and the order of the log still shows a stop that
  // came after the send's latest event.
  const isStoppedLast = read.envelopes.some((stop) => stop.seq > row.last_seq);

  // At the same time as the retry, either may have come first, and the stop is the safe reading.
  return {
    isForgotten,
    isStopped: stops.length > 0,
    isStoppedSinceRetry:
      (action?.work !== undefined && stops.length > 0) ||
      isStoppedLast ||
      stops.some(
        (stop) => row.owner_retry_at_ms === null || stop.stopped_at_ms >= row.owner_retry_at_ms,
      ),
  };
}
