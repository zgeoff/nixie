import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_CODING, CODING_KINDS, SESSION_SUBJECT_TYPE } from '../constants.ts';
import { readSessionName } from '../input/read-session-name.ts';
import { writeCodingEvent } from '../record/write-coding-event.ts';
import { codingRefusal } from '../refusals/coding-refusal.ts';
import type { CodingRefusal } from '../refusals/coding-refusal.ts';
import { describeCodingRefusal } from '../refusals/describe-coding-refusal.ts';
import { codingIDField } from '../sessions/coding-id-field.ts';
import { readSession } from '../state/read-session.ts';
import { toCodingID } from '../to-coding-id.ts';
import type { CodingScope } from '../types.ts';
import { pickOpenRefusal } from './pick-open-refusal.ts';

const closeInput = z.strictObject({ codingID: codingIDField });
const closeOutput = z.object({ codingID: field.id(SESSION_SUBJECT_TYPE) });

// Takes a session that is over off the coding sessions list, and keeps its history.
export function buildClose(): Operation<
  CodingScope,
  z.output<typeof closeInput>,
  z.output<typeof closeOutput>,
  CodingRefusal
> {
  return {
    description:
      'Takes a coding session that ended or was let go off the coding sessions list. Its history stays.',
    input: closeInput,
    output: closeOutput,
    refusal: codingRefusal,
    describeRefusal: describeCodingRefusal,
    impact: () => CHANGES_CODING,
    describe: async (input, tx) => {
      const name = await readSessionName(tx, input.codingID);

      return { sentence: `Close the coding session ${name}`, fields: [] };
    },
    apply: async (tx, input) => {
      const session = await readSession(tx, input.codingID);

      const refusal = pickOpenRefusal(session);

      if (refusal !== null) {
        return refuse(refusal);
      }

      if (session?.is_closed === 1) {
        return refuse({ kind: 'already-closed' } as const);
      }

      await writeCodingEvent(tx, {
        kind: CODING_KINDS.closed,
        sessionID: input.codingID,
        clear: {},
      });

      return done({ codingID: toCodingID(input.codingID) });
    },
  };
}
