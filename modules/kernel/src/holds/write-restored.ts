import type { KernelWriteTx } from '../kernel-parts.ts';
import { closeQuestion } from '../questions/close-question.ts';
import { readSendRow } from '../sends/steps/read-send-row.ts';
import { writeSendUnknown } from '../sends/steps/write-send-unknown.ts';
import type { SendsDeps } from '../sends/types.ts';
import { EVERYTHING, HOLD_KINDS, RESTORED_REASON } from './constants.ts';
import { writeHeldAnswerDropped } from './write-held-answer-dropped.ts';
import { writeHold } from './write-hold.ts';

export interface StoreCopy {
  readonly copyID: string;
  readonly takenAtMs: number;
}

// The store is an old copy, so what was about to go out may have gone since. One transaction holds
// everything, counts each waiting send as tried, and asks each held answer's question again. No work
// starts before the store's mark is gone, so a start cut in between runs this again.
export async function writeRestored(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  copy: StoreCopy,
): Promise<void> {
  const heldAnswers = await ktx.db
    .selectFrom('kernel_held_answers')
    .selectAll()
    .orderBy('at_ms')
    .orderBy('question_id')
    .execute();

  for (const row of heldAnswers) {
    await writeHeldAnswerDropped(ktx, row);
  }

  await ktx.append({
    kind: HOLD_KINDS.restored,
    subject: { type: 'kernel.hold', id: copy.copyID },
    clear: { copyID: copy.copyID, takenAtMs: copy.takenAtMs },
  });

  await writeHold(deps.context, ktx, {
    kind: 'held',
    subject: EVERYTHING,
    reason: RESTORED_REASON,
  });

  const waiting = await ktx.db
    .selectFrom('kernel_sends')
    .select(['send_id', 'state'])
    .where('state', 'in', ['queued', 'attempting', 'waiting-answer'])
    .orderBy('queued_at_ms')
    .orderBy('send_id')
    .execute();

  for (const row of waiting) {
    await ktx.append({
      kind: 'kernel.send-restored',
      subject: { type: 'kernel.send', id: row.send_id },
      clear: { takenAtMs: copy.takenAtMs },
    });

    const question =
      row.state === 'waiting-answer'
        ? await ktx.db
            .selectFrom('kernel_questions')
            .selectAll()
            .where('send_id', '=', row.send_id)
            .where('state', '=', 'open')
            .executeTakeFirst()
        : undefined;

    const restored = await readSendRow(ktx, row.send_id);

    if (question !== undefined) {
      // Its attempt question closes as expired, and sends asks instead whether the send happened.
      await closeQuestion(ktx, deps.parts, question, { kind: 'expired', source: 'policy' });
    } else if (restored !== undefined) {
      await writeSendUnknown(ktx, deps, restored);
    }
  }
}
