import type { WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';

interface StepEnded {
  readonly nextAtMs: number | null;

  // The time belongs to a turn that isn't finished.
  readonly isTurnOpen: boolean;

  // The open turn takes no more messages.
  readonly isTurnFull: boolean;

  // false leaves an interrupt that committed as the step ended for the thread's next step.
  readonly heardInterrupt: boolean;
}

// The step is over: it asks to look again then, or waits for the next message. What was held for a
// call the step never repeated reaches the thread now.
export async function writeStepEnded(
  tx: WriteTx<ThreadsScope>,
  threadID: string,
  ended: StepEnded,
): Promise<void> {
  const thread = await readThreadRow(tx, threadID);

  // A step that took nothing and asks for nothing leaves nothing to clear.
  if (
    thread?.is_stepping === 0 &&
    thread.is_interrupted === 0 &&
    thread.next_at_ms === ended.nextAtMs &&
    thread.is_turn_open === (ended.isTurnOpen ? 1 : 0) &&
    thread.is_turn_full === (ended.isTurnFull ? 1 : 0)
  ) {
    return;
  }

  await tx.append({
    kind: THREAD_KINDS.stepEnded,
    subject: { type: THREAD_SUBJECT_TYPE, id: threadID },
    clear: {
      nextAtMs: ended.nextAtMs,
      heardInterrupt: ended.heardInterrupt,
      isTurnOpen: ended.isTurnOpen,
      ...(ended.isTurnFull ? { isTurnFull: true } : {}),
    },
  });
}
