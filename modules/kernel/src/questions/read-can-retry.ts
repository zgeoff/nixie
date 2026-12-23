import type { KernelParts, KernelReadTx } from '../kernel-parts.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';
import type { QuestionRow } from './types.ts';

// False for an open question about a send that it is too late to send again.
export function readCanRetry(
  ktx: KernelReadTx,
  parts: KernelParts,
  row: Pick<QuestionRow, 'reason' | 'send_id' | 'state'>,
): Promise<boolean> {
  if (row.reason !== 'unknown-send' || row.send_id === null || row.state !== 'open') {
    return Promise.resolve(true);
  }

  return parts().sends.readCanRetry(ktx, QUESTION_SCHEMAS.sendID.parse(row.send_id));
}
