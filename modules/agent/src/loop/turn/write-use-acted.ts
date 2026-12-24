import type { WriteTx } from '@heynixie/kernel';
import { TOOL_USE_ACTED } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { buildToolUseSubject } from './build-tool-use-subject.ts';
import { getUseAnswer } from './get-use-answer.ts';

// Ties the input that the thread kept, before the use had an action, to the action the use began. A
// forget of the action follows the quotes from here to that input. One that came first is done now.
export async function writeUseActed(
  tx: WriteTx<LoopScope>,
  records: readonly LoopRecord[],
  toolUseID: string,
  actionID: string,
): Promise<void> {
  const subject = buildToolUseSubject(getUseAnswer(records, toolUseID).requestID, toolUseID);
  const action = { type: 'kernel.action', id: actionID };

  await tx.append({
    kind: TOOL_USE_ACTED,
    subject,
    clear: {},
    payload: {},
    references: [{ role: 'quotes', target: action }],
  });

  const isForgotten = await tx.readIsErased(action);

  if (isForgotten) {
    await tx.forget(subject);
  }
}
