import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { probeIsConnected } from '../connection/probe-is-connected.ts';
import {
  CHANGES_CODING,
  CODING_KINDS,
  SESSION_SUBJECT_TYPE,
  WATCHED_EVENTS,
} from '../constants.ts';
import { readSessionName } from '../input/read-session-name.ts';
import { writeCodingEvent } from '../record/write-coding-event.ts';
import { codingRefusal } from '../refusals/coding-refusal.ts';
import type { CodingRefusal } from '../refusals/coding-refusal.ts';
import { describeCodingRefusal } from '../refusals/describe-coding-refusal.ts';
import { pickFollowedRefusal } from '../refusals/pick-followed-refusal.ts';
import { codingIDField } from '../sessions/coding-id-field.ts';
import { watchField } from '../sessions/watch-field.ts';
import { readSession } from '../state/read-session.ts';
import { toCodingID } from '../to-coding-id.ts';
import type { CodingScope } from '../types.ts';

const watchInput = z.strictObject({
  codingID: codingIDField,
  events: watchField.describe(
    'The whole set of events that wake you, such as ["waiting", "blocked"], or [] for only those that always do: waiting when it needs an answer, idle when it stops for now, gone when it is out of reach, progress, blocked and decision for its notes, and ended, whose last reply otherwise waits for your next turn. An answer to coding_message always wakes you.',
  ),
});

const watchOutput = z.object({
  codingID: field.id(SESSION_SUBJECT_TYPE),
  events: z.array(z.enum(WATCHED_EVENTS)),
});

export function buildWatch(): Operation<
  CodingScope,
  z.output<typeof watchInput>,
  z.output<typeof watchOutput>,
  CodingRefusal
> {
  return {
    description:
      'Changes which events of a coding session wake you. Every other event waits in its history, which coding_read shows.',
    input: watchInput,
    output: watchOutput,
    refusal: codingRefusal,
    describeRefusal: describeCodingRefusal,
    isOffered: probeIsConnected,
    impact: () => ({ ...CHANGES_CODING, undoable: true }),
    describe: async (input, tx) => {
      const name = await readSessionName(tx, input.codingID);

      return {
        sentence: `Change what of the coding session ${name} wakes the assistant`,
        fields: [{ label: 'Events', value: input.events.join(', ') }],
      };
    },
    apply: async (tx, input) => {
      const session = await readSession(tx, input.codingID);

      const refusal = pickFollowedRefusal(session);

      if (refusal !== null) {
        return refuse(refusal);
      }

      const watched = [...new Set(input.events)];

      await writeCodingEvent(tx, {
        kind: CODING_KINDS.watchSet,
        sessionID: input.codingID,
        clear: { watched },
      });

      return done({ codingID: toCodingID(input.codingID), events: watched });
    },
  };
}
