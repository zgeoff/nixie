import { done, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import { z } from 'zod';
import { CALL_SUBJECT_TYPE } from '../constants.ts';
import { writeNews } from '../end/write-news.ts';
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

const output = z.object({ callID: CALL_FIELDS.callID });

const refusal = z.discriminatedUnion('kind', [
  CALL_REFUSALS.doNotDisturb,
  CALL_REFUSALS.quietHours,
  CALL_REFUSALS.callRunning,
  CALL_REFUSALS.noBrowser,
  CALL_REFUSALS.tooMany,
  CALL_REFUSALS.notConnected,
]);

export function buildRing(
  parts: CallParts,
): Operation<CallsScope, z.infer<typeof input>, z.infer<typeof output>, z.infer<typeof refusal>> {
  // As the settings stood when the operation was last offered. nixie reads the text just after that,
  // and a description of its own can't read the settings.
  const offered: { ringsPerHour: number | null } = { ringsPerHour: null };

  const readIsOffered = async (tx: ReadTx<CallsScope>): Promise<boolean> => {
    const settings = await parts.settings.read(tx);

    offered.ringsPerHour = settings.values.ringsPerHour;

    return readHasKey(tx);
  };

  return {
    get description() {
      return renderRingDescription(offered.ringsPerHour);
    },
    toolName: 'calls_ring',
    input,
    content: ['reason'],
    output,
    refusal,
    describeRefusal: describeCallRefusal,
    isOffered: readIsOffered,
    check: async (_given, tx) => {
      const refused = await readRingRefusal(tx, parts);

      return refused === null ? undefined : refuse(refused);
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

      const settings = await parts.settings.read(tx);

      const endsAtMs = tx.nowMs + settings.values.ringSeconds * 1000;
      const rungBy = findAskingThread(tx.action.cause);

      const call = await writeCallOpened(tx, parts, {
        startedBy: 'nixie',
        sessionID: null,
        tabID: null,
        rungBy,
        ringEndsAtMs: endsAtMs,
        reason: given.reason,
      });

      await parts.options.ring(tx.wired, {
        link: `/calls?ring=${call.callID}`,
        endsAtMs,
        cause: { type: CALL_SUBJECT_TYPE, id: call.callID },
      });

      const conversation = parts.options.conversationThreadID;

      await writeNews(
        tx,
        parts,
        { call_id: call.callID, thread_id: call.threadID },
        {
          what: 'rang',
          to: conversation,
          wake: false,
          reason: rungBy === conversation ? null : given.reason,
        },
      );

      return done({ callID: call.callID });
    },
  };
}

const DESCRIPTION =
  "Rings {{ owner.name }}'s browsers for a voice call with you, and gives the call's ID while it rings. Use it only when something needs {{ owner.name }} now and a message could reach them too late, such as a change to a plan they are about to act on. For anything that can wait, send a notice with notifications_send instead, and send one when the ring is refused. When {{ owner.name }} answers, the call opens by saying your reason, and it runs on a thread of its own. How the ring ended reaches you as a message: answered, declined, or missed when nobody answered.";

// Leaves the limit out until the settings were read.
function renderRingDescription(ringsPerHour: number | null): string {
  if (ringsPerHour === null) {
    return DESCRIPTION;
  }

  const times = ringsPerHour === 1 ? 'once' : `${String(ringsPerHour)} times`;

  return `${DESCRIPTION} You can ring at most ${times} an hour.`;
}
