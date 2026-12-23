import type { KernelWriteTx } from '../../kernel-parts.ts';
import { closeQuestion } from '../../questions/close-question.ts';
import { tooLateReason } from '../constants.ts';
import { resolveStartBefore } from '../resolve-start-before.ts';
import type { SendsDeps } from '../types.ts';
import { readSendIntent } from './read-send-intent.ts';
import { readSendRow } from './read-send-row.ts';
import { writeSendOutcome } from './write-send-outcome.ts';

// Ends a send that waits for its next attempt once the time to start one has passed, with the
// question that would have led to it.
export async function writeTooLate(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  sendID: string,
): Promise<void> {
  const row = await readSendRow(ktx, sendID);

  if (row?.state !== 'queued' && row?.state !== 'waiting-answer') {
    return;
  }

  const send = deps.context.operations.get(row.operation)?.operation.send;

  const intent =
    send === undefined ? null : await readSendIntent(ktx.tx, deps.context.log, row, send);

  if (send === undefined || intent?.kind !== 'present') {
    return;
  }

  const startBeforeMs = resolveStartBefore(send, intent.value, row);

  if (startBeforeMs === null || deps.context.clock.now() <= startBeforeMs) {
    return;
  }

  await writeSendOutcome(ktx, deps, row, {
    kind: 'failed',
    reason: tooLateReason,
    tooLate: true,
  });

  const question = await ktx.db
    .selectFrom('kernel_questions')
    .selectAll()
    .where('send_id', '=', sendID)
    .where('state', '=', 'open')
    .executeTakeFirst();

  if (question !== undefined) {
    await closeQuestion(ktx, deps.parts, question, { kind: 'expired', source: 'operation' });
  }
}
