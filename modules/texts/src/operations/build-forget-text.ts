import { done, refuse } from '@heynixie/kernel';
import type { DescriptionField, Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { TEXT_SUBJECT_TYPE } from '../constants.ts';
import { readHasNumber } from '../state/read-has-number.ts';
import { readTextRow } from '../state/read-text-row.ts';
import { readTexts } from '../state/read-texts.ts';
import type { TextsScope } from '../types.ts';
import { textIDInput } from './build-read-text.ts';
import { describeTextRefusal, textRefusal } from './describe-text-refusal.ts';
import { readNumberRefusal } from './read-number-refusal.ts';

const forgetOutput = z.object({
  kind: z.literal('forgotten'),

  // A damaged record hid what it links to, so something that quotes the text may stay.
  mayLeaveQuotes: z.literal(true).exactOptional(),
});

// Erases the words of the text, each message that woke for it and each result that opened it.
export function buildForgetText(): Operation<
  TextsScope,
  z.infer<typeof textIDInput>,
  z.infer<typeof forgetOutput>,
  z.infer<typeof textRefusal>
> {
  return {
    description:
      'Erases one text for good: its sender, its words and each message that woke you with it. Use it when {{ owner.name }} asks you to forget a text, or for a code you no longer need. The phone provider keeps its own copy.',
    input: textIDInput,
    output: forgetOutput,
    refusal: textRefusal,
    describeRefusal: describeTextRefusal,
    isOffered: readHasNumber,
    check: (_input, tx) => readNumberRefusal(tx),
    impact: () => ({
      changesData: true,
      undoable: false,
      destinations: [],
      widensAccess: false,
    }),
    describe: async (input, tx) => ({
      sentence: 'Forget a text',
      fields: await readFields(tx, input.textID),
    }),
    apply: async (tx, input) => {
      const refused = await readNumberRefusal(tx);

      if (refused !== undefined) {
        return refused;
      }

      const row = await readTextRow(tx, input.textID);

      if (row?.direction !== 'in' || row.event_id === null) {
        return refuse({ kind: 'unknown-text' as const });
      }

      const erased = await tx.forget({ type: TEXT_SUBJECT_TYPE, id: row.text_id });

      return done({
        kind: 'forgotten' as const,
        ...(erased.mayLeaveQuotes === true ? { mayLeaveQuotes: true as const } : {}),
      });
    },
  };
}

async function readFields(
  tx: ReadTx<TextsScope>,
  textID: string,
): Promise<readonly DescriptionField[]> {
  const row = await readTextRow(tx, textID);

  const [text] = row?.direction === 'in' ? await readTexts(tx, [row]) : [];
  const from = text?.from ?? null;
  const body = text?.body ?? null;

  return [
    ...(from === null ? [] : [{ label: 'From', value: from }]),
    ...(body === null ? [] : [{ label: 'Text', value: body }]),
  ];
}
