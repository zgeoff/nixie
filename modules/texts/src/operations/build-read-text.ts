import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_TEXTS, TEXT_SUBJECT_TYPE } from '../constants.ts';
import { readHasNumber } from '../state/read-has-number.ts';
import { readTextRow } from '../state/read-text-row.ts';
import { readTexts } from '../state/read-texts.ts';
import type { TextsScope } from '../types.ts';
import { describeTextRefusal, textRefusal } from './describe-text-refusal.ts';
import { readNumberRefusal } from './read-number-refusal.ts';

export const textIDInput = z.strictObject({
  textID: field.id(TEXT_SUBJECT_TYPE).describe('The ID of the text, such as txt_7k2d.'),
});

const readOutput = z.object({
  from: field.outsideText().nullable(),
  body: field.outsideText().nullable(),
  atMs: field.time(),
});

export function buildReadText(): Operation<
  TextsScope,
  z.infer<typeof textIDInput>,
  z.infer<typeof readOutput>,
  z.infer<typeof textRefusal>
> {
  return {
    description:
      'Opens one text that arrived at your own phone number, and returns its sender, its words and when it came. Use it for a text that texts_list found.',
    input: textIDInput,
    output: readOutput,
    refusal: textRefusal,
    describeRefusal: describeTextRefusal,
    isOffered: readHasNumber,
    check: (_input, tx) => readNumberRefusal(tx),
    impact: () => READS_TEXTS,
    describe: () => ({ sentence: 'Read a text', fields: [] }),
    apply: async (tx, input) => {
      const refused = await readNumberRefusal(tx);

      if (refused !== undefined) {
        return refused;
      }

      const row = await readTextRow(tx, input.textID);

      const [text] = row?.direction === 'in' ? await readTexts(tx, [row]) : [];

      return text === undefined
        ? refuse({ kind: 'unknown-text' as const })
        : done({ from: text.from, body: text.body, atMs: text.atMs });
    },
  };
}
