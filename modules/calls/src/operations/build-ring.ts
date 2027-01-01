import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import { z } from 'zod';
import { CALL_SUBJECT_TYPE } from '../constants.ts';
import { CALL_REFUSALS, describeCallRefusal } from '../refusals/call-refusals.ts';
import { readRingRefusal } from '../refusals/read-ring-refusal.ts';
import { readHasKey } from '../state/read-has-key.ts';
import type { CallParts, CallsScope } from '../types.ts';
import { CALL_FIELDS } from './call-fields.ts';
import { CALL_IMPACTS } from './call-impacts.ts';
import { writeCallOpened } from './write-call-opened.ts';

const input = z.strictObject({
  reason: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .describe(
      "Why you ring, in 1 or 2 short sentences that the call says to {{ owner.name }} first, such as 'Your 3pm moved to 4pm and the venue changed.'",
    ),
});

const output = z.object({ callID: CALL_FIELDS.callID, isQuietHours: z.boolean() });

const refusal = z.discriminatedUnion('kind', [
  CALL_REFUSALS.doNotDisturb,
  CALL_REFUSALS.callRunning,
  CALL_REFUSALS.noBrowser,
  CALL_REFUSALS.notConnected,
  CALL_REFUSALS.unknownThread,
  CALL_REFUSALS.noAgent,
  CALL_REFUSALS.chooseAgent,
  CALL_REFUSALS.unknownAgent,
  CALL_REFUSALS.noThread,
]);

export function buildRing(
  parts: CallParts,
): Operation<CallsScope, z.infer<typeof input>, z.infer<typeof output>, z.infer<typeof refusal>> {
  return {
    description:
      "Rings {{ owner.name }}'s browsers for a voice call with you, and gives the call's ID while it rings. Use it only when something needs {{ owner.name }} now and a message could reach them too late, such as a change to a plan they are about to act on. For anything that can wait, send a notice with notifications_send instead, and send one when the ring is refused. The call belongs to the thread you ring from: when {{ owner.name }} answers, it opens by saying your reason, and what comes of it returns to that thread. You will receive a message when the ring is answered, declined or missed. You can ring during quiet hours, and the result says whether you did. To check quiet hours before ringing, use notifications_read.",
    toolName: 'calls_ring',
    input,
    content: ['reason'],
    output,
    refusal,
    describeRefusal: describeCallRefusal,
    isOffered: readHasKey,
    check: async (_given, tx) => {
      const refused = await readRingRefusal(tx, parts);

      if (refused !== null) {
        return refuse(refused);
      }

      const parent = await parts.options.resolveCallParent(tx.wired, {
        startedBy: 'nixie',
        action: tx.action,
      });

      return parent.kind === 'found' ? undefined : refuse(parent);
    },
    impact: () => CALL_IMPACTS.changes,
    describe: (given) => ({
      sentence: 'Ring you for a call',
      fields: [{ label: 'Reason', value: given.reason, edit: { kind: 'text', path: ['reason'] } }],
      approveLabel: 'Ring',
    }),
    apply: async (tx, given) => {
      const refused = await readRingRefusal(tx, parts);

      if (refused !== null) {
        return refuse(refused);
      }

      const parent = await parts.options.resolveCallParent(tx.wired, {
        startedBy: 'nixie',
        action: tx.action,
      });

      if (parent.kind !== 'found') {
        return refuse(parent);
      }

      const settings = await parts.settings.read(tx);

      const isQuietHours = (await parts.options.readQuietEndMs(tx.wired)) !== null;
      const endsAtMs = tx.nowMs + settings.values.ringSeconds * 1000;
      const rungBy = findAskingThread(tx.action.cause);

      const call = await writeCallOpened(tx, parts, {
        startedBy: 'nixie',
        parent,
        sessionID: null,
        tabID: null,
        rungBy,
        ringEndsAtMs: endsAtMs,
        reason: given.reason,
      });

      await parts.options.ring(tx.wired, {
        link: `${parts.options.linkThread(parent.threadID)}?ring=${call.callID}`,
        endsAtMs,
        cause: { type: CALL_SUBJECT_TYPE, id: call.callID },
      });

      return done({ callID: call.callID, isQuietHours });
    },
  };
}
