import type { WriteTx } from '@heynixie/kernel';
import type { RequestEnded } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopScope } from '../types.ts';
import { appendLoopEvent } from './append-loop-event.ts';
import type { StepRun } from './types.ts';
import { writeRequestVerdict } from './write-request-verdict.ts';

// Ends a request whose answer came back after a forget took words or a picture it was built from. Nothing of the
// answer is kept, and what it cost still counts.
export async function writeForgottenAnswer(
  tx: WriteTx<LoopScope>,
  run: StepRun,
  ended: Omit<RequestEnded, 'scopeID'>,
): Promise<void> {
  await appendLoopEvent(tx, run.thread.threadID, LOOP_KINDS.requestEnded, {
    clear: {
      turnID: ended.turnID,
      requestID: ended.requestID,
      purpose: ended.purpose,
      outcome: 'interrupted',
      cutBy: 'forget',
      ...(ended.usage === null ? {} : { usage: { ...ended.usage } }),
    },
    copies: [],
    payload: { detail: 'something it was built from was forgotten' },
  });

  await writeRequestVerdict(tx, run, { ...ended, cutBy: 'forget' });
}
