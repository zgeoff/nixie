import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import { z } from 'zod';
import { runServiceCall } from '../call/run-service-call.ts';
import { toContacts } from '../connection/to-contacts.ts';
import { CHANGES_CODING, CODING_KINDS, SEND_WAIT_MS, SESSION_SUBJECT_TYPE } from '../constants.ts';
import { readSessionName } from '../input/read-session-name.ts';
import { writeCodingEvent } from '../record/write-coding-event.ts';
import { writeEnd } from '../record/write-end.ts';
import { codingRefusal } from '../refusals/coding-refusal.ts';
import type { CodingRefusal } from '../refusals/coding-refusal.ts';
import { describeCodingRefusal } from '../refusals/describe-coding-refusal.ts';
import { pickFollowedRefusal } from '../refusals/pick-followed-refusal.ts';
import { codingIDField } from '../sessions/coding-id-field.ts';
import { readService } from '../state/read-service.ts';
import { readSession } from '../state/read-session.ts';
import { toCodingID } from '../to-coding-id.ts';
import type { CodingParts, CodingScope, SessionRow } from '../types.ts';

const stopInput = z.strictObject({ codingID: codingIDField });

const stopOutput = z.object({
  codingID: field.id(SESSION_SUBJECT_TYPE),
  state: z.enum(['ended', 'let-go', 'stopping']),
});

const stopIntent = z.object({
  codingID: z.string(),
  externalID: z.string(),
  threadID: z.string().nullable(),
});

type StopIntent = z.infer<typeof stopIntent>;

const DESCRIPTION = [
  'Stops a coding session that nixie started, or lets go of one that you joined, which then keeps running in its service.',
  'state is ended or let-go, or stopping for a session that is still starting and stops once it has begun.',
].join(' ');

// Stops a started session in the service. A joined one is let go inside nixie.
export function buildStop(
  parts: CodingParts,
): Operation<
  CodingScope,
  z.output<typeof stopInput>,
  z.output<typeof stopOutput>,
  CodingRefusal,
  undefined,
  StopIntent
> {
  return {
    description: DESCRIPTION,
    input: stopInput,
    output: stopOutput,
    refusal: codingRefusal,
    describeRefusal: describeCodingRefusal,
    check: async (input, tx) => {
      const session = await readSession(tx, input.codingID);

      const refusal = pickStopRefusal(session);

      return refusal === null ? undefined : refuse(refusal);
    },
    impact: async (input, tx) => {
      const session = await readSession(tx, input.codingID);
      const service = await readService(tx);

      return {
        ...CHANGES_CODING,
        contacts: session?.how === 'joined' ? [] : toContacts(service),
        destinations: [{ kind: 'coding-session', id: input.codingID }],
        uses: [],
        price: 0,
      };
    },
    describe: async (input, tx) => {
      const name = await readSessionName(tx, input.codingID);
      const session = await readSession(tx, input.codingID);

      return {
        sentence:
          session?.how === 'joined'
            ? `Let go of the coding session ${name}, which keeps running`
            : `Stop the coding session ${name}`,
        fields: [],
      };
    },
    apply: async (tx, input) => {
      const session = await readSession(tx, input.codingID);

      const refusal = pickStopRefusal(session);

      if (refusal !== null || session === null) {
        return refuse(refusal ?? ({ kind: 'unknown-session' } as const));
      }

      const codingID = toCodingID(input.codingID);

      if (session.external_id === null) {
        await writeStopWanted(tx, session);

        return done({ codingID, state: 'stopping' as const });
      }

      if (session.how === 'joined') {
        await writeCodingEvent(tx, {
          kind: CODING_KINDS.letGo,
          sessionID: codingID,
          clear: { reason: 'stopped' },
        });

        await tx.withdrawQuestions({ type: SESSION_SUBJECT_TYPE, id: codingID });

        return done({ codingID, state: 'let-go' as const });
      }

      return tx.send({
        codingID,
        externalID: session.external_id,
        threadID: findAskingThread(tx.action.cause),
      });
    },
    send: {
      intent: stopIntent,
      retry: { kind: 'repeatable' },
      whenUnknown: 'fail',
      runsWhileHeld: true,
      waitMs: SEND_WAIT_MS,
      attempt: async (intent, context) => {
        // The service may have no such session any more, and then it has ended as asked.
        await runServiceCall(context, parts, (called) =>
          called.service.stop(called.line, intent.externalID),
        );

        return null;
      },
      record: async (tx, intent, outcome) => {
        const session = await readSession(tx, intent.codingID);

        const isFollowed = session?.is_followed === 1;

        if (outcome.kind !== 'done') {
          if (session !== null && isFollowed) {
            await writeStopWanted(tx, session);
          }

          return;
        }

        if (session !== null && isFollowed) {
          await writeEnd(tx, session, {
            reason: 'stopped',
            atMs: tx.nowMs,
            text: null,
            stoppedBy: intent.threadID,
          });
        }

        return done({ codingID: toCodingID(intent.codingID), state: 'ended' as const });
      },
    },
  };
}

function pickStopRefusal(session: SessionRow | null): CodingRefusal | null {
  return session?.state === 'starting' ? null : pickFollowedRefusal(session);
}

// Kept once, so a stop that the service never answered is tried again in the background.
async function writeStopWanted(
  tx: Parameters<typeof writeCodingEvent>[0],
  session: SessionRow,
): Promise<void> {
  if (session.is_stop_wanted === 0) {
    await writeCodingEvent(tx, {
      kind: CODING_KINDS.stopWanted,
      sessionID: session.session_id,
      clear: {},
    });
  }
}
