import type { WriteTx } from '@heynixie/kernel';
import type { PricedRequest } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import { readRecordsSince } from '../state/read-records-since.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import { pickOpenRequest } from './pick-open-request.ts';
import { collectOpenTurn } from './pick-step.ts';

type StoppedRequest = Omit<PricedRequest, 'feature' | 'threadID' | 'run'>;

// Ends the request that was out as its thread ended, because no later step does. Its usage comes too
// late to count. Returns null when none was out.
export async function writeStoppedRequest(
  tx: WriteTx<LoopScope>,
  threadID: string,
): Promise<StoppedRequest | null> {
  const records = await readRecordsSince(tx, threadID, LOOP_KINDS.turnEnded);

  const turn = collectOpenTurn(records);
  const open = turn === null ? null : pickOpenRequest(turn.records);

  if (turn === null || open === null) {
    return null;
  }

  const { sentTo, ...request } = open;
  const cutBy = 'user';

  await appendLoopEvent(tx, threadID, LOOP_KINDS.requestEnded, {
    clear: {
      turnID: turn.turnID,
      requestID: open.requestID,
      purpose: open.purpose,
      outcome: 'interrupted',
      cutBy,
    },
    copies: [],
    payload: { detail: 'the thread ended while the request was out' },
  });

  return {
    ...request,
    ...sentTo,
    turnID: turn.turnID,
    usage: null,
    isFree: false,
    error: null,
    cutBy,
  };
}
