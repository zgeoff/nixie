import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CALL_REFUSALS, describeCallRefusal } from '../refusals/call-refusals.ts';
import { readCall } from '../state/read-call.ts';
import type { CallParts, CallsScope } from '../types.ts';
import { CALL_FIELDS } from './call-fields.ts';
import { CALL_IMPACTS } from './call-impacts.ts';

const input = z.strictObject({ callID: CALL_FIELDS.callID, tabID: CALL_FIELDS.tabID });
const output = z.object({ callID: CALL_FIELDS.callID });
const refusal = z.discriminatedUnion('kind', [CALL_REFUSALS.notFound, CALL_REFUSALS.otherTab]);

// Lets the sound of a call through to the tab that started or answered it, and to no other.
export function buildListen(
  parts: CallParts,
): Operation<CallsScope, z.infer<typeof input>, z.infer<typeof output>, z.infer<typeof refusal>> {
  return {
    description: 'Opens the sound of a call, for the tab that carries it.',
    input,
    content: [],
    output,
    refusal,
    describeRefusal: describeCallRefusal,
    impact: () => CALL_IMPACTS.reads,
    describe: () => ({ sentence: 'Open the sound of the call', fields: [] }),
    apply: async (tx, given) => {
      const call = await readCall(tx, given.callID);

      if (call === null || call.state === 'ended') {
        return refuse({ kind: 'not-found' as const });
      }

      const isCarrier =
        call.tab_id === given.tabID &&
        call.session_id === parts.options.pickSessionID(tx.action.cause);

      return isCarrier ? done({ callID: given.callID }) : refuse({ kind: 'other-tab' as const });
    },
  };
}
