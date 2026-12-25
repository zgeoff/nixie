import type { WriteTx } from '@heynixie/kernel';
import type { RequestEnded } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { pickOpenedScope } from './pick-opened-scope.ts';
import type { StepRun } from './types.ts';

// Hands the thread each request's end in the transaction that records it, so a restart counts it
// once, and records a limit the thread reached, which ends the turn before another request.
export async function writeRequestVerdict(
  tx: WriteTx<LoopScope>,
  run: Pick<StepRun, 'thread' | 'records' | 'runtime'>,
  end: Omit<RequestEnded, 'scopeID'>,
): Promise<void> {
  const ended: RequestEnded = { ...end, ...pickOpenedScope(run.records, end.turnID) };

  await run.runtime.hearPriced(tx.wired, ended);

  const verdict = await run.thread.requestEnded?.(tx.wired, ended);

  if (verdict !== 'limit') {
    return;
  }

  await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.limited, {
    clear: { turnID: end.turnID, requestID: end.requestID },
    copies: [],
    payload: {},
  });
}
