import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { writeNews } from '../end/write-news.ts';
import { CALL_REFUSALS, describeCallRefusal } from '../refusals/call-refusals.ts';
import { readStartRefusal } from '../refusals/read-start-refusal.ts';
import type { CallParts, CallsScope } from '../types.ts';
import { CALL_FIELDS } from './call-fields.ts';
import { CALL_IMPACTS } from './call-impacts.ts';
import { writeCallOpened } from './write-call-opened.ts';

const input = z.strictObject({ tabID: CALL_FIELDS.tabID });

const refusal = z.discriminatedUnion('kind', [
  CALL_REFUSALS.notConnected,
  CALL_REFUSALS.noPrice,
  CALL_REFUSALS.callRunning,
  CALL_REFUSALS.noRoom,
]);

export function buildStart(
  parts: CallParts,
): Operation<
  CallsScope,
  z.infer<typeof input>,
  z.infer<typeof CALL_FIELDS.openedCall>,
  z.infer<typeof refusal>
> {
  return {
    description: 'Starts a call with the assistant, which this tab carries.',
    input,
    content: [],
    output: CALL_FIELDS.openedCall,
    refusal,
    describeRefusal: describeCallRefusal,
    impact: () => CALL_IMPACTS.changes,
    describe: () => ({ sentence: 'Start a call', fields: [] }),
    apply: async (tx, given) => {
      const refused = await readStartRefusal(tx, parts);

      if (refused !== null) {
        return refuse(refused);
      }

      const call = await writeCallOpened(tx, parts, {
        startedBy: 'you',
        sessionID: parts.options.pickSessionID(tx.action.cause),
        tabID: given.tabID,
        rungBy: null,
        ringEndsAtMs: null,
      });

      await parts.messages.deliver(tx.wired, call.threadID, 'opening', {
        key: `${call.callID}/opening`,
        value: {},
        copies: [],
        wake: true,
      });

      await writeNews(
        tx,
        parts,
        { call_id: call.callID, thread_id: call.threadID },
        { what: 'started', to: parts.options.conversationThreadID, wake: true },
      );

      return done(call);
    },
  };
}
