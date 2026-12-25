import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CALL_ENDS } from '../constants.ts';
import { writeCallEnd } from '../end/write-call-end.ts';
import { CALL_REFUSALS, describeCallRefusal } from '../refusals/call-refusals.ts';
import { readCall } from '../state/read-call.ts';
import type { CallParts, CallsScope } from '../types.ts';
import { CALL_FIELDS } from './call-fields.ts';
import { CALL_IMPACTS } from './call-impacts.ts';

const input = z.strictObject({ callID: CALL_FIELDS.callID });
const output = z.object({ endedBy: z.enum(CALL_ENDS) });
const refusal = z.discriminatedUnion('kind', [CALL_REFUSALS.notFound, CALL_REFUSALS.answered]);

export function buildDecline(
  parts: CallParts,
): Operation<CallsScope, z.infer<typeof input>, z.infer<typeof output>, z.infer<typeof refusal>> {
  return {
    description: 'Declines a ring, on every browser.',
    input,
    content: [],
    output,
    refusal,
    describeRefusal: describeCallRefusal,
    impact: () => CALL_IMPACTS.changes,
    describe: () => ({ sentence: 'Decline the call', fields: [] }),
    apply: async (tx, given) => {
      const call = await readCall(tx, given.callID);

      if (call === null) {
        return refuse({ kind: 'not-found' as const });
      }

      if (call.state === 'connecting' || call.state === 'live') {
        return refuse({ kind: 'answered' as const });
      }

      const endedBy = await writeCallEnd(tx, parts, {
        callID: call.call_id,
        endedBy: 'declined',
      });

      return done({ endedBy });
    },
  };
}
