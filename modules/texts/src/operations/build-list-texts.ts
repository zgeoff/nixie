import { done, field, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { isTextMatch } from '../arrivals/is-text-match.ts';
import { READS_TEXTS, TEXT_SUBJECT_TYPE } from '../constants.ts';
import { readArrivedRows } from '../state/read-arrived-rows.ts';
import { readHasNumber } from '../state/read-has-number.ts';
import { readNumber } from '../state/read-number.ts';
import { readTextRow } from '../state/read-text-row.ts';
import { readTexts } from '../state/read-texts.ts';
import type { OpenedText } from '../state/read-texts.ts';
import type { TextRow, TextsScope } from '../types.ts';
import { describeTextRefusal, textRefusal } from './describe-text-refusal.ts';
import { readNumberRefusal } from './read-number-refusal.ts';
import { toTextID } from './to-text-id.ts';

const listInput = z.strictObject({
  from: z
    .string()
    .min(1)
    .exactOptional()
    .describe(
      'One sender to list, as a whole number such as +15550100001 or a whole sender name, in any case. Leave it out for every sender.',
    ),
  limit: z
    .int()
    .min(1)
    .max(50)
    .exactOptional()
    .describe('The most texts to return, from 1 to 50. Leave it out for 20.'),
  before: field
    .id(TEXT_SUBJECT_TYPE)
    .exactOptional()
    .describe("The last page's next, to read older texts. Leave it out to start at the newest."),
});

const DEFAULT_LIMIT = 20;

const listedText = z.object({
  textID: field.id(TEXT_SUBJECT_TYPE),
  from: field.outsideText().nullable(),
  body: field.outsideText().nullable(),
  atMs: field.time(),
});

const listOutput = z.object({
  number: z.string(),
  texts: z.array(listedText),
  next: field.id(TEXT_SUBJECT_TYPE).nullable(),
});

export function buildListTexts(): Operation<
  TextsScope,
  z.infer<typeof listInput>,
  z.infer<typeof listOutput>,
  z.infer<typeof textRefusal>
> {
  return {
    description:
      'Lists the texts that arrived at your own phone number, newest first, each with its ID, sender, words and time, and returns that number. Use it to find a text, or to learn your number. When a sign-up asks for a phone number, set a wait for texts.arrived with triggers_set first, with a short window, then give the site your number, type the code from the text that wakes you, and forget the text with texts_forget. When the site refuses the number, ask {{ owner.name }} to take over. When next is not null, more texts are left.',
    input: listInput,
    output: listOutput,
    refusal: textRefusal,
    describeRefusal: describeTextRefusal,
    isOffered: readHasNumber,
    check: (_input, tx) => readNumberRefusal(tx),
    impact: () => READS_TEXTS,
    describe: () => ({ sentence: 'List the texts that arrived', fields: [] }),
    apply: async (tx, input) => {
      const number = await readNumber(tx);

      if (number === null) {
        return refuse({ kind: 'no-number' as const });
      }

      const before = input.before === undefined ? null : await readTextRow(tx, input.before);

      if (before === undefined) {
        return refuse({ kind: 'unknown-text' as const });
      }

      const page = await readPage(tx, {
        ...input,
        limit: input.limit ?? DEFAULT_LIMIT,
        before,
      });

      return done({
        number: number.number,
        texts: page.texts.map((text) => ({
          ...text,
          textID: toTextID(text.textID),
        })),
        next: page.next === null ? null : toTextID(page.next),
      });
    },
  };
}

interface PageQuery {
  readonly from?: string;
  readonly limit: number;
  readonly before: TextRow | null;
}

// A sender is sealed, so a list of one sender opens the texts a batch at a time until its page is full.
async function readPage(
  tx: ReadTx<TextsScope>,
  query: PageQuery,
): Promise<{ readonly texts: readonly OpenedText[]; readonly next: string | null }> {
  const match = query.from === undefined ? {} : { from: [query.from] };
  const texts: OpenedText[] = [];
  let before = query.before;

  // One more than the page says whether any are left.
  while (texts.length <= query.limit) {
    const rows = await readArrivedRows(tx, { before, limit: query.limit + 1 });
    const opened = await readTexts(tx, rows);

    texts.push(...opened.filter((text) => isTextMatch(match, text)));

    before = rows.at(-1) ?? null;

    if (rows.length <= query.limit) {
      break;
    }
  }

  const shown = texts.slice(0, query.limit);

  return {
    texts: shown,
    next: texts.length > shown.length ? (shown.at(-1)?.textID ?? null) : null,
  };
}
