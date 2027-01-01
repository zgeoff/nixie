import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CALL_KINDS, CALL_SUBJECT_TYPE } from '../constants.ts';
import { writeNews } from '../end/write-news.ts';
import { CALL_REFUSALS, describeCallRefusal } from '../refusals/call-refusals.ts';
import { readCall } from '../state/read-call.ts';
import type { CallParts, CallsScope } from '../types.ts';
import { CALL_FIELDS } from './call-fields.ts';
import { CALL_IMPACTS } from './call-impacts.ts';
import { pickAnswer } from './pick-answer.ts';

const input = z.strictObject({ callID: CALL_FIELDS.callID, tabID: CALL_FIELDS.tabID });
const refusal = z.discriminatedUnion('kind', [CALL_REFUSALS.notFound, CALL_REFUSALS.ringOver]);

// Of two browsers that answer at once, the first commit carries the call.
export function buildAnswer(
  parts: CallParts,
): Operation<
  CallsScope,
  z.infer<typeof input>,
  z.infer<typeof CALL_FIELDS.openedCall>,
  z.infer<typeof refusal>
> {
  return {
    description: 'Answers a ring, and this tab then carries the call.',
    input,
    content: [],
    output: CALL_FIELDS.openedCall,
    refusal,
    describeRefusal: describeCallRefusal,
    impact: () => CALL_IMPACTS.changes,
    describe: () => ({ sentence: 'Answer the call', fields: [] }),
    apply: async (tx, given) => {
      const call = await readCall(tx, given.callID);

      if (call === null) {
        return refuse({ kind: 'not-found' as const });
      }

      const sessionID = parts.options.pickSessionID(tx.action.cause);
      const answer = pickAnswer(call, { sessionID, tabID: given.tabID, nowMs: tx.nowMs });

      if (answer === 'ring-over') {
        return refuse({ kind: 'ring-over' as const });
      }

      if (answer !== 'repeat') {
        await tx.append({
          kind: CALL_KINDS.answered,
          subject: { type: CALL_SUBJECT_TYPE, id: call.call_id },
          clear: { sessionID, tabID: given.tabID },
        });
      }

      if (answer === 'answer') {
        await parts.messages.deliver(tx.wired, call.thread_id, 'opening', {
          key: `${call.call_id}/opening`,
          value: {},

          wake: true,
        });

        if (call.rung_by !== null) {
          await writeNews(tx, parts, call, { what: 'answered', to: call.rung_by });
        }
      }

      return done({
        callID: given.callID,
        threadID: call.thread_id,
        parentThreadID: call.parent_thread_id,
      });
    },
  };
}
