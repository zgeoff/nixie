import type { ToolOutcome } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import { CALL_SUBJECT_TYPE, TOOL_USED } from '../constants.ts';
import type { CallsScope } from '../types.ts';

export interface ToolUsed {
  readonly toolUseID: string;

  // The result to keep with the call, with references in place of protected bodies.
  readonly text: string;

  // null when nothing ran, or nobody knows what ran.
  readonly outcome: Pick<ToolOutcome, 'kind' | 'actionID'> | null;
}

export async function writeToolUse(
  tx: WriteTx<CallsScope>,
  callID: string,
  used: ToolUsed,
): Promise<void> {
  const outcome = used.outcome;
  const subject = { type: CALL_SUBJECT_TYPE, id: callID } as const;

  await tx.append({
    kind: TOOL_USED,
    subject,
    references:
      outcome?.actionID === undefined
        ? []
        : [{ role: 'quotes', target: { type: 'kernel.action', id: outcome.actionID } }],
    clear: {
      toolUseID: used.toolUseID,
      kind: outcome?.kind ?? 'unknown',
    },
    payload: { text: used.text },
  });
}
