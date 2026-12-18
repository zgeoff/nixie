import type { WriteTx } from '@heynixie/kernel';
import { RULE_SUBJECT_TYPE, WAKE_KINDS } from '../constants.ts';
import type { WakesScope } from '../types.ts';

export async function writeRuleEnded(
  tx: WriteTx<WakesScope>,
  ruleID: string,
  reason: 'cancelled' | 'thread-ended',
): Promise<void> {
  await tx.append({
    kind: WAKE_KINDS.ended,
    subject: { type: RULE_SUBJECT_TYPE, id: ruleID },
    clear: { reason },
  });
}
