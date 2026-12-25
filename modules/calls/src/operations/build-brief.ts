import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CALL_SUBJECT_TYPE } from '../constants.ts';
import { CALL_REFUSALS, describeCallRefusal } from '../refusals/call-refusals.ts';
import { readCall } from '../state/read-call.ts';
import type { CallParts, CallsScope } from '../types.ts';
import { CALL_FIELDS } from './call-fields.ts';
import { CALL_IMPACTS } from './call-impacts.ts';

const input = z.strictObject({
  callID: CALL_FIELDS.callID.describe('The call to pass it to, as calls_list shows it.'),
  text: z
    .string()
    .trim()
    .min(1)
    .max(4000)
    .describe('What the call should know, such as news that came in while you talk.'),
});

const refusal = z.discriminatedUnion('kind', [CALL_REFUSALS.notFound, CALL_REFUSALS.ended]);

export function buildBrief(
  parts: CallParts,
): Operation<CallsScope, z.infer<typeof input>, null, z.infer<typeof refusal>> {
  return {
    description:
      'Passes something to a call that is going on. The call takes it as background and brings it up at a pause, and never over {{ owner.name }}.',
    toolName: 'calls_brief',
    input,
    content: ['text'],
    output: z.null(),
    refusal,
    describeRefusal: describeCallRefusal,
    impact: () => CALL_IMPACTS.changes,
    describe: (given) => ({
      sentence: 'Pass something to your call',
      fields: [{ label: 'Text', value: given.text, edit: { kind: 'text', path: ['text'] } }],
    }),
    apply: async (tx, given) => {
      const call = await readCall(tx, given.callID);

      if (call === null) {
        return refuse({ kind: 'not-found' as const });
      }

      if (call.state === 'ended') {
        return refuse({ kind: 'ended' as const });
      }

      // While the call rings the brief waits, and the step that the answer starts reads it.
      await parts.messages.deliver(tx.wired, call.thread_id, 'brief', {
        key: tx.action.id,
        value: { text: given.text },
        copies: [{ type: CALL_SUBJECT_TYPE, id: call.call_id }],
        wake: call.state !== 'ringing',
      });

      return done(null);
    },
  };
}
