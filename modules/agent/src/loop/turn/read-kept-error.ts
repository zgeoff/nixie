import type { ReadTx } from '@heynixie/kernel';
import { readQuotedSubjects } from '../state/read-quoted-subjects.ts';
import type { LoopScope } from '../types.ts';
import type { EventParts } from './append-loop-event.ts';
import { probeRequestLost } from './probe-request-lost.ts';
import type { SentIDs, StepRun } from './types.ts';

interface FailedRequest {
  readonly sentIDs: SentIDs;
  readonly detail: string;
}

// What the record of a failed request keeps of its error. An error can repeat any words of the request, so
// it quotes all that the request quoted. Ask in the transaction that keeps the record: once something the
// request held is forgotten, no later forget would find the words, so nixie keeps its own in their place.
export async function readKeptError(
  tx: ReadTx<LoopScope>,
  run: StepRun,
  failed: FailedRequest,
): Promise<Pick<EventParts, 'payload' | 'references'>> {
  const isLost = await probeRequestLost(tx, run, failed.sentIDs);

  if (isLost) {
    return { payload: { detail: 'the error may repeat something that was forgotten' } };
  }

  const quoted = await readQuotedSubjects(tx, run.thread.threadID, failed.sentIDs);

  return {
    payload: { detail: failed.detail },
    references: quoted.map((target) => ({ role: 'quotes', target })),
  };
}
