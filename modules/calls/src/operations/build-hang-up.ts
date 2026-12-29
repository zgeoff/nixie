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
const refusal = z.discriminatedUnion('kind', [CALL_REFUSALS.notFound, CALL_REFUSALS.locked]);

// Every signed-in browser may hang up any call. One that locked itself may end only the live call that it
// carries, so nobody who finds it can do more than end the talk.
export function buildHangUp(
  parts: CallParts,
): Operation<CallsScope, z.infer<typeof input>, z.infer<typeof output>, z.infer<typeof refusal>> {
  return {
    description:
      'Ends a call and says who ended it. Use calls_list to find the call. To decline a call that is still ringing, use calls_decline.',
    input,
    content: [],
    output,
    refusal,
    describeRefusal: describeCallRefusal,
    check: async (given, tx) => {
      const mayHangUp = await readMayHangUp(tx, parts, given.callID);

      return mayHangUp ? undefined : refuse({ kind: 'locked' as const });
    },
    impact: () => CALL_IMPACTS.changes,
    describe: () => ({ sentence: 'Hang up', fields: [] }),
    apply: async (tx, given) => {
      const call = await readCall(tx, given.callID);

      if (call === null) {
        return refuse({ kind: 'not-found' as const });
      }

      const byOwner = parts.options.isOwner(tx.action.actor);
      const endedByOwner = call.state === 'ringing' ? 'declined' : 'you';
      const endsAs = byOwner ? endedByOwner : 'nixie';

      const endedBy = await writeCallEnd(tx, parts, { callID: call.call_id, endedBy: endsAs });

      return done({ endedBy });
    },
  };
}

type CheckTx = Parameters<NonNullable<ReturnType<typeof buildHangUp>['check']>>[1];

async function readMayHangUp(tx: CheckTx, parts: CallParts, callID: string): Promise<boolean> {
  const sessionID = parts.options.pickSessionID(tx.action.cause);

  if (sessionID === null) {
    return true;
  }

  const isOpen = await parts.options.isSessionOpen(tx.wired, sessionID);

  if (isOpen) {
    return true;
  }

  const call = await readCall(tx, callID);

  return call?.state === 'live' && call.session_id === sessionID;
}
