import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_CODING, SESSION_SUBJECT_TYPE } from '../constants.ts';
import { readSessionName } from '../input/read-session-name.ts';
import { codingRefusal } from '../refusals/coding-refusal.ts';
import type { CodingRefusal } from '../refusals/coding-refusal.ts';
import { describeCodingRefusal } from '../refusals/describe-coding-refusal.ts';
import { codingIDField } from '../sessions/coding-id-field.ts';
import { readSession } from '../state/read-session.ts';
import { toCodingID } from '../to-coding-id.ts';
import type { CodingScope } from '../types.ts';
import { pickOpenRefusal } from './pick-open-refusal.ts';

const forgetInput = z.strictObject({ codingID: codingIDField });
const forgetOutput = z.object({ codingID: field.id(SESSION_SUBJECT_TYPE) });

// Erases a session's name, brief, notes and answers, with each message that told a thread of them.
export function buildForget(): Operation<
  CodingScope,
  z.output<typeof forgetInput>,
  z.output<typeof forgetOutput>,
  CodingRefusal
> {
  return {
    description:
      'Erases all that nixie holds of a coding session that ended or was let go. What the coding service keeps stays there.',
    input: forgetInput,
    output: forgetOutput,
    refusal: codingRefusal,
    describeRefusal: describeCodingRefusal,
    check: async (input, tx) => {
      const session = await readSession(tx, input.codingID);

      const refusal = pickOpenRefusal(session);

      return refusal === null ? undefined : refuse(refusal);
    },
    impact: () => CHANGES_CODING,
    describe: async (input, tx) => {
      const name = await readSessionName(tx, input.codingID);

      return {
        sentence: `Forget the coding session ${name}`,
        fields: [{ label: 'In the coding service', value: 'It stays there as it is.' }],
      };
    },
    apply: async (tx, input) => {
      const session = await readSession(tx, input.codingID);

      const refusal = pickOpenRefusal(session);

      if (refusal !== null) {
        return refuse(refusal);
      }

      await tx.forget({ type: SESSION_SUBJECT_TYPE, id: input.codingID });

      return done({ codingID: toCodingID(input.codingID) });
    },
  };
}
