import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { NUMBER_KINDS, NUMBER_SUBJECT_TYPE } from '../constants.ts';
import { readHasNumber } from '../state/read-has-number.ts';
import { readNumber } from '../state/read-number.ts';
import type { ProviderKeys, TextsScope } from '../types.ts';
import { NO_NUMBER_WORDS, noNumber } from './no-number.ts';

const disconnectInput = z.strictObject({});

// The key goes in this commit. A text that still waits then ends unsent, as its attempt finds no number.
export function buildDisconnectNumber(
  keys: Pick<ProviderKeys, 'remove'>,
): Operation<TextsScope, z.infer<typeof disconnectInput>, null, z.infer<typeof noNumber>> {
  return {
    description:
      "Disconnects the assistant's phone number, and erases its key. The texts that arrived stay.",
    input: disconnectInput,
    output: z.null(),
    refusal: noNumber,
    describeRefusal: () => NO_NUMBER_WORDS,
    check: async (_input, tx) => {
      const hasNumber = await readHasNumber(tx);

      return hasNumber ? undefined : refuse({ kind: 'no-number' as const });
    },
    impact: () => ({
      changesData: true,
      undoable: false,
      destinations: [],
      contacts: [],
      widensAccess: false,
    }),
    describe: async (_input, tx) => {
      const number = await readNumber(tx);

      return {
        sentence: 'Disconnect the phone number',
        fields: number === null ? [] : [{ label: 'Number', value: number.number }],
      };
    },
    apply: async (tx) => {
      const number = await readNumber(tx);

      if (number === null) {
        return refuse({ kind: 'no-number' as const });
      }

      const subject = { type: NUMBER_SUBJECT_TYPE, id: number.numberID } as const;

      await keys.remove(tx, number.secretRef);
      await tx.append({ kind: NUMBER_KINDS.disconnected, subject });

      // A yes to an old card would send the text from the number that you connect next.
      await tx.withdrawQuestions(subject);

      return done(null);
    },
  };
}
