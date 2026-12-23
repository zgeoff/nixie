import type { KernelWriteTx } from '../../kernel-parts.ts';
import { closeQuestion } from '../../questions/close-question.ts';
import type { SendsDeps } from '../types.ts';
import { readOpenSendQuestion } from './read-open-send-question.ts';
import { readSendRow } from './read-send-row.ts';
import { writeStuck } from './write-stuck.ts';

// Ends a send that waits for its next attempt once nothing here has its operation, with the question
// that would have led to that attempt.
export async function writeOperationGone(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  sendID: string,
): Promise<void> {
  const row = await readSendRow(ktx, sendID);

  if (row?.state !== 'queued' && row?.state !== 'waiting-answer') {
    return;
  }

  const question = await readOpenSendQuestion(ktx, sendID);

  await writeStuck(ktx, deps, row, {
    why: `${row.operation} has gone`,
    reason: 'operation-gone',
  });

  // The send has moved on by now, so closing its question changes nothing else.
  if (question !== undefined) {
    await closeQuestion(ktx, deps.parts, question, { kind: 'expired', source: 'operation' });
  }
}
