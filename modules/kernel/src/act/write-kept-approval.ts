import { writeHeldAnswer } from '../holds/write-held-answer.ts';
import type { KernelWriteTx, ResumeRequest } from '../kernel-parts.ts';
import { readClosedState, readQuestionRow } from '../questions/claim-question.ts';
import type { Claim } from '../questions/types.ts';
import type { Hold } from '../types.ts';

// Records the approval under the same writer that saw the hold, so a cancellation can never slip
// between the two. A replay leaves its existing held answer in place.
export async function writeKeptApproval(
  ktx: KernelWriteTx,
  request: ResumeRequest,
  by: readonly Hold[],
): Promise<Extract<Claim, { kind: 'held' | 'closed' }>> {
  if (request.checkHeld !== null) {
    await request.checkHeld(ktx);

    const row = await readQuestionRow(ktx, request.answer.questionID);

    if (row !== undefined && row.state !== 'open') {
      return { kind: 'closed', state: readClosedState(row) };
    }

    await writeHeldAnswer(ktx, request.answerer, request.answer, by);
  }

  return { kind: 'held', by };
}
