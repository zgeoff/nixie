import { parseStored } from '@heynixie/events';
import { z } from 'zod';
import { STORED_CONTACTS } from '../places/stored-contacts.ts';

const payloads = {
  'kernel.question-raised': z.object({
    descriptionJSON: z.string().exactOptional(),
    reasonJSON: z.string().exactOptional(),
  }),

  // Only an approval of an action keeps the places it covers. The note and the edited input stay out,
  // because nothing reads them back.
  'kernel.question-answered': z.object({ contacts: STORED_CONTACTS.exactOptional() }),
  'kernel.question-put-off': z.object({ note: z.string().exactOptional() }),
};

export type QuestionPayloads = {
  readonly [Kind in keyof typeof payloads]: z.output<(typeof payloads)[Kind]>;
};

const readers: { readonly [Kind in keyof QuestionPayloads]: z.ZodType<QuestionPayloads[Kind]> } =
  payloads;

// The one reader of the sealed payload of each question event that keeps one.
export function parseQuestionPayload<Kind extends keyof QuestionPayloads>(
  kind: Kind,
  payload: unknown,
): QuestionPayloads[Kind] {
  return parseStored(kind, readers[kind], payload);
}
